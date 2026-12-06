"""토스증권 Open API 조회 전용 MCP 서버 (https://dmnkx.com/mcp/toss).

빌드할 때 받은 토스증권 OpenAPI 명세에서 `GET /api/...` 작업만 골라 MCP 도구로 만듭니다.
주문·조건주문을 생성·정정·취소하는 쓰기 API는 도구로 만들지 않습니다.
대시보드 FastAPI의 `/mcp/toss` 경로에서 Streamable HTTP로 제공합니다. 이전 주소 `/mcp`는 별칭으로 남겨 둡니다.
고정 Bearer 토큰 또는 이 서비스용 OAuth 액세스 토큰으로 인증합니다.
"""

import asyncio
import contextlib
import hmac
import json
import os
import re
import time
from pathlib import Path
from threading import Lock
from urllib.parse import quote

import httpx

import oauth
from mcp import types
from mcp.server.lowlevel import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings

SECRETS = Path('/run/dashboard-secrets')
SPEC_FILE = Path(__file__).with_name('toss-openapi.json')
TOSS_API = 'https://openapi.tossinvest.com'
ACCOUNT_HEADER = 'X-Tossinvest-Account'
DEFAULT_ACCOUNT = os.environ.get('DASHBOARD_TOSS_ACCOUNT') or None
ALLOWED_HOSTS = [host.strip() for host in (
    os.environ.get('DASHBOARD_MCP_ALLOWED_HOSTS') or 'dmnkx.com,www.dmnkx.com,localhost:*,127.0.0.1:*'
).split(',') if host.strip()]
MAX_RESULT_CHARS = 100_000
SCOPES = ['toss:read']
CONSENT = '승인하면 이 앱이 시세와 내 계좌·보유 주식·주문 내역을 조회할 수 있습니다. 주문은 할 수 없습니다.'
RESOURCE = oauth.register_resource('/mcp/toss', SCOPES, '토스증권 조회', CONSENT)
# 서비스별 경로로 옮기기 전의 주소입니다. 기존 연결(고정 토큰, aud=/mcp 토큰)이 끊기지 않게 남겨 둡니다.
LEGACY_RESOURCE = oauth.register_resource('/mcp', SCOPES, '토스증권 조회 (이전 주소)', CONSENT)
AUTH_FAILURE_LIMIT = 20
AUTH_FAILURE_WINDOW = 60


def read_secret(name):
    try:
        return (SECRETS / name).read_text().strip() or None
    except OSError:
        return None


MCP_TOKEN = read_secret('mcp-token')
TOSS_CLIENT_ID = read_secret('toss-client-id')
TOSS_CLIENT_SECRET = read_secret('toss-client-secret')


# ---------- OpenAPI 명세 → MCP 도구 ----------

def snake_case(name):
    return re.sub(r'(?<!^)(?=[A-Z])', '_', name).lower()


def resolve(spec, node, depth=0):
    """명세 안의 $ref를 펼칩니다. 순환 참조에 대비해 깊이를 제한합니다."""
    if depth > 8:
        return {}
    if isinstance(node, dict):
        if '$ref' in node:
            target = spec
            for part in node['$ref'].lstrip('#/').split('/'):
                target = target[part]
            return resolve(spec, target, depth + 1)
        return {key: resolve(spec, value, depth + 1) for key, value in node.items()
                if key not in ('example', 'examples', 'xml')}
    if isinstance(node, list):
        return [resolve(spec, value, depth + 1) for value in node]
    return node


def load_tools():
    spec = json.loads(SPEC_FILE.read_text())
    tools = {}
    for path, operations in spec.get('paths', {}).items():
        operation = operations.get('get')
        # 조회 전용: GET 작업만 도구로 만듭니다.
        if not operation or not path.startswith('/api/'):
            continue
        properties, required, parameters, needs_account = {}, [], [], False
        for raw in operation.get('parameters', []):
            parameter = resolve(spec, raw)
            if parameter.get('in') == 'header':
                if parameter.get('name') == ACCOUNT_HEADER:
                    needs_account = True
                continue
            if parameter.get('in') not in ('query', 'path'):
                continue
            schema = dict(parameter.get('schema') or {'type': 'string'})
            if parameter.get('description'):
                schema['description'] = parameter['description'].strip()
            properties[parameter['name']] = schema
            parameters.append((parameter['name'], parameter['in']))
            if parameter.get('required'):
                required.append(parameter['name'])
        if needs_account:
            properties['account'] = {
                'type': 'integer',
                'description': '조회할 계좌의 accountSeq. 비우면 기본 계좌(첫 번째 계좌)를 사용합니다. '
                               'toss_get_accounts로 확인할 수 있습니다.',
            }
        name = 'toss_' + snake_case(operation.get('operationId') or path.strip('/').replace('/', '_'))
        summary = (operation.get('summary') or name).strip()
        description = (operation.get('description') or '').strip()
        text = f'{summary}\n\n{description}' if description else summary
        tools[name] = {
            'path': path,
            'parameters': parameters,
            'needs_account': needs_account,
            'tool': types.Tool(
                name=name,
                title=summary,
                description=text[:2000],
                inputSchema={'type': 'object', 'properties': properties, 'required': required,
                             'additionalProperties': False},
                annotations=types.ToolAnnotations(readOnlyHint=True, destructiveHint=False,
                                                  idempotentHint=True, openWorldHint=True),
            ),
        }
    return tools


try:
    TOOLS = load_tools()
    SPEC_ERROR = None
except (OSError, ValueError, KeyError) as error:
    TOOLS, SPEC_ERROR = {}, f'토스증권 OpenAPI 명세를 읽지 못했습니다: {type(error).__name__}'


# ---------- 토스증권 API 클라이언트 ----------

class TossError(Exception):
    pass


class TossClient:
    """액세스 토큰은 클라이언트당 하나만 유효하므로 서버 전체에서 하나를 공유합니다."""

    def __init__(self):
        self.token = None
        self.expires_at = 0.0
        self.default_account = DEFAULT_ACCOUNT
        self.lock = asyncio.Lock()
        self.http = None

    def client(self):
        if self.http is None:
            self.http = httpx.AsyncClient(base_url=TOSS_API, timeout=10)
        return self.http

    async def access_token(self, refresh=False):
        if not TOSS_CLIENT_ID or not TOSS_CLIENT_SECRET:
            raise TossError('토스증권 Open API 자격 증명이 설정되지 않았습니다. 서버 비밀 설정의 Toss 항목에 '
                            'ClientID와 ClientSecret을 넣고 서버에서 ./deploy.sh restart를 실행하세요.')
        async with self.lock:
            if not refresh and self.token and time.time() < self.expires_at - 60:
                return self.token
            response = await self.client().post('/oauth2/token', data={
                'grant_type': 'client_credentials',
                'client_id': TOSS_CLIENT_ID,
                'client_secret': TOSS_CLIENT_SECRET,
            })
            if response.status_code != 200:
                raise TossError(f'토스증권 토큰 발급 실패 (HTTP {response.status_code}): {error_text(response)}')
            body = response.json()
            self.token = body['access_token']
            self.expires_at = time.time() + int(body.get('expires_in', 3600))
            return self.token

    async def get(self, path, params=None, account=None):
        headers = {}
        if account is not None:
            headers[ACCOUNT_HEADER] = str(account)
        refreshed = waited = False
        while True:
            token = await self.access_token()
            response = await self.client().get(path, params=params, headers={**headers, 'Authorization': f'Bearer {token}'})
            code = error_code(response)
            if response.status_code == 401 and code in ('expired-token', 'token-revoked', 'invalid-token') and not refreshed:
                refreshed = True
                await self.access_token(refresh=True)
                continue
            if response.status_code == 429 and not waited:
                waited = True
                await asyncio.sleep(min(float(response.headers.get('Retry-After') or 1), 3))
                continue
            if response.status_code >= 400:
                raise TossError(f'토스증권 API 오류 (HTTP {response.status_code}): {error_text(response)}')
            return response.json()

    async def account(self, requested):
        if requested is not None:
            return requested
        if self.default_account is None:
            accounts = (await self.get('/api/v1/accounts')).get('result') or []
            if not accounts:
                raise TossError('조회할 수 있는 토스증권 계좌가 없습니다.')
            self.default_account = accounts[0]['accountSeq']
        return self.default_account


def error_code(response):
    try:
        body = response.json()
    except ValueError:
        return None
    error = body.get('error') if isinstance(body, dict) else None
    if isinstance(error, dict):
        return error.get('code')
    return body.get('code') or body.get('error') if isinstance(body, dict) else None


def error_text(response):
    try:
        body = response.json()
    except ValueError:
        return response.text[:300]
    error = body.get('error', body) if isinstance(body, dict) else body
    if isinstance(error, str) and isinstance(body, dict) and body.get('error_description'):
        return f"{error} / {body['error_description']}"
    if isinstance(error, dict):
        return ' / '.join(str(error[key]) for key in ('code', 'message', 'error_description', 'error') if error.get(key))
    return str(error)[:300]


toss = TossClient()


# ---------- MCP 서버 ----------

server = Server(
    'dmnkx-tossinvest',
    version='1.0.0',
    instructions='토스증권 Open API를 조회 전용으로 제공합니다. 시세·종목·환율·장 운영 시간·랭킹·지수·섹터와 '
                 '본인 계좌의 보유 주식·거래·주문 내역을 조회할 수 있으며, 주문·조건주문을 만들거나 바꾸는 기능은 없습니다. '
                 '종목 코드는 국내는 6자리(예: 005930), 미국은 티커(예: AAPL)를 씁니다.',
)


@server.list_tools()
async def list_tools():
    return [entry['tool'] for entry in TOOLS.values()]


@server.call_tool()
async def call_tool(name, arguments):
    if SPEC_ERROR:
        raise TossError(SPEC_ERROR)
    entry = TOOLS.get(name)
    if entry is None:
        raise TossError(f'알 수 없는 도구입니다: {name}')
    arguments = dict(arguments or {})
    path = entry['path']
    params = {}
    for parameter, location in entry['parameters']:
        value = arguments.get(parameter)
        if value is None:
            continue
        if location == 'path':
            path = path.replace('{' + parameter + '}', quote(str(value), safe=''))
        elif isinstance(value, bool):
            params[parameter] = 'true' if value else 'false'
        elif isinstance(value, list):
            params[parameter] = ','.join(str(item) for item in value)
        else:
            params[parameter] = value
    account = await toss.account(arguments.get('account')) if entry['needs_account'] else None
    result = await toss.get(path, params, account)
    text = json.dumps(result, ensure_ascii=False, indent=1)
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + '\n… (응답이 길어 잘렸습니다. count·limit 인자로 범위를 줄이세요.)'
    return [types.TextContent(type='text', text=text)]


session_manager = StreamableHTTPSessionManager(
    app=server,
    json_response=True,
    stateless=True,
    security_settings=TransportSecuritySettings(enable_dns_rebinding_protection=True, allowed_hosts=ALLOWED_HOSTS,
                                                allowed_origins=[]),
)


@contextlib.asynccontextmanager
async def lifespan(_app):
    async with session_manager.run():
        try:
            yield
        finally:
            if toss.http is not None:
                await toss.http.aclose()


# ---------- 인증 ----------

auth_lock = Lock()
auth_failures = []


async def send_json(send, status, body, headers=()):
    payload = json.dumps(body, ensure_ascii=False).encode()
    await send({'type': 'http.response.start', 'status': status, 'headers': [
        (b'content-type', b'application/json; charset=utf-8'),
        (b'cache-control', b'no-store'),
        *headers,
    ]})
    await send({'type': 'http.response.body', 'body': payload})


class McpEndpoint:
    """요청을 Bearer 토큰으로 확인한 뒤 MCP 세션 관리자에 넘기는 ASGI 앱입니다.
    OAuth 액세스 토큰은 이 엔드포인트의 리소스용으로 발급된 것만 받습니다."""

    def __init__(self, resource, manager=None):
        self.resource = resource
        self.manager = manager
        metadata = oauth.metadata_url(resource)
        scopes = ' '.join(oauth.RESOURCES[resource]['scopes'])
        self.challenge = f'Bearer realm="dmnkx-mcp", resource_metadata="{metadata}", scope="{scopes}"'.encode()

    async def __call__(self, scope, receive, send):
        if MCP_TOKEN is None and not oauth.SIGNING_KEY:
            await send_json(send, 503, {'error': 'MCP 토큰이 설정되지 않았습니다.'})
            return
        now = time.monotonic()
        with auth_lock:
            auth_failures[:] = [moment for moment in auth_failures if now - moment < AUTH_FAILURE_WINDOW]
            limited = len(auth_failures) >= AUTH_FAILURE_LIMIT
        if limited:
            await send_json(send, 429, {'error': '인증 실패가 많습니다. 잠시 후 다시 시도하세요.'}, [(b'retry-after', b'60')])
            return
        header = dict(scope.get('headers') or []).get(b'authorization', b'').decode('latin-1')
        scheme, _, token = header.partition(' ')
        token = token.strip()
        # 고정 토큰(Claude Code 등) 또는 OAuth 액세스 토큰(ChatGPT 등)을 받습니다.
        valid = scheme.lower() == 'bearer' and token and (
            (MCP_TOKEN is not None and hmac.compare_digest(token.encode(), MCP_TOKEN.encode()))
            or oauth.validate_access_token(token, self.resource))
        if not valid:
            with auth_lock:
                auth_failures.append(now)
            await send_json(send, 401, {'error': '유효한 Bearer 토큰이 필요합니다.'},
                            [(b'www-authenticate', self.challenge)])
            return
        await (self.manager or session_manager).handle_request(scope, receive, send)


endpoint = McpEndpoint(RESOURCE)
legacy_endpoint = McpEndpoint(LEGACY_RESOURCE)
