"""MCP용 최소 OAuth 2.1 인가 서버. 여러 MCP 서비스(/mcp/<서비스>)가 이 인가 서버를 함께 씁니다.

ChatGPT 같은 원격 MCP 클라이언트는 고정 API 키를 쓸 수 없고 authorization code + PKCE만 지원합니다.
이 모듈은 대시보드의 관리자 OTP를 로그인 수단으로 써서 토큰을 발급합니다.

- 보호 리소스 메타데이터(RFC 9728)와 인가 서버 메타데이터(RFC 8414)를 제공합니다.
- 클라이언트는 CIMD(Client ID Metadata Document) 또는 DCR(RFC 7591)로 식별합니다. DCR 결과는 저장하지 않고 서명해 돌려줍니다.
- 인가 코드, 액세스 토큰, 갱신 토큰은 1Password에 보관한 키로 HMAC-SHA256 서명한 JWT라 서버를 다시 시작해도 유효합니다.
"""

import base64
import hashlib
import hmac
import html
import json
import os
import re
import secrets
import time
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request as HttpRequest, urlopen

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

ISSUER = (os.environ.get('DASHBOARD_PUBLIC_URL') or 'https://dmnkx.com').rstrip('/')
# MCP 서비스마다 보호 리소스(주소)와 권한을 등록합니다. 인가 서버(OTP 승인)는 하나를 함께 씁니다.
RESOURCES = {}
EXTRA_SCOPES = {'openid', 'offline_access'}
CIMD_HOSTS = {host.strip().lower() for host in (
    os.environ.get('DASHBOARD_OAUTH_CIMD_HOSTS') or 'chatgpt.com,openai.com,claude.ai'
).split(',') if host.strip()}
CODE_SECONDS = 300
REQUEST_SECONDS = 600
ACCESS_SECONDS = 3600
REFRESH_SECONDS = 30 * 24 * 3600
CIMD_CACHE_SECONDS = 3600
CIMD_MAX_BYTES = 64 * 1024
no_store = {'Cache-Control': 'no-store', 'Pragma': 'no-cache'}


def read_key():
    try:
        return Path('/run/dashboard-secrets/oauth-signing-key').read_text().strip().encode() or None
    except OSError:
        return None


SIGNING_KEY = read_key()
# 대시보드(main.py)가 관리자 OTP 확인 함수를 넣어 줍니다. 성공하면 None, 실패하면 (상태, 문구)를 돌려줍니다.
verify_otp = None

used_lock = Lock()
used_ids = {}
cimd_lock = Lock()
cimd_cache = {}


class OAuthError(Exception):
    def __init__(self, error, description, status=400):
        super().__init__(description)
        self.error, self.description, self.status = error, description, status


# ---------- 서명 토큰 (JWT, HS256) ----------

def b64encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def b64decode(text):
    return base64.urlsafe_b64decode(text + '=' * (-len(text) % 4))


def sign(claims, kind, seconds):
    now = int(time.time())
    payload = {'iss': ISSUER, 'typ': kind, 'iat': now, 'exp': now + seconds, 'jti': secrets.token_urlsafe(12), **claims}
    header = b64encode(json.dumps({'alg': 'HS256', 'typ': 'JWT'}, separators=(',', ':')).encode())
    body = b64encode(json.dumps(payload, separators=(',', ':'), ensure_ascii=False).encode())
    signature = b64encode(hmac.digest(SIGNING_KEY, f'{header}.{body}'.encode(), 'sha256'))
    return f'{header}.{body}.{signature}'


def verify(token, kind):
    """서명, 종류, 발급자, 만료를 확인하고 내용을 돌려줍니다. 문제가 있으면 None입니다."""
    if not SIGNING_KEY or not isinstance(token, str) or token.count('.') != 2:
        return None
    header, body, signature = token.split('.')
    expected = b64encode(hmac.digest(SIGNING_KEY, f'{header}.{body}'.encode(), 'sha256'))
    if not hmac.compare_digest(signature, expected):
        return None
    try:
        claims = json.loads(b64decode(body))
    except ValueError:
        return None
    if claims.get('typ') != kind or claims.get('iss') != ISSUER or int(claims.get('exp', 0)) < time.time():
        return None
    return claims


def use_once(claims):
    """인가 코드와 갱신 토큰을 한 번만 쓰게 합니다. 이미 쓴 것이면 False입니다."""
    now = time.time()
    with used_lock:
        for jti, expiry in list(used_ids.items()):
            if expiry < now:
                del used_ids[jti]
        if claims['jti'] in used_ids:
            return False
        used_ids[claims['jti']] = claims['exp']
    return True


def register_resource(path, scopes, name, description):
    """MCP 서비스를 보호 리소스로 등록하고 리소스 주소를 돌려줍니다. 예: '/mcp/toss' → 'https://dmnkx.com/mcp/toss'"""
    url = ISSUER + path
    RESOURCES[url] = {'path': path, 'scopes': list(scopes), 'name': name, 'description': description}
    return url


def metadata_url(resource):
    # RFC 9728 경로 삽입: https://host/.well-known/oauth-protected-resource/<리소스 경로>
    return f"{ISSUER}/.well-known/oauth-protected-resource{RESOURCES[resource]['path']}"


def validate_access_token(token, resource):
    """그 서비스(리소스)용으로 발급된 액세스 토큰인지 확인합니다. 다른 서비스의 토큰은 거부합니다."""
    claims = verify(token, 'access')
    if not claims or claims.get('aud') != resource or resource not in RESOURCES:
        return False
    return bool(set(str(claims.get('scope', '')).split()) & set(RESOURCES[resource]['scopes']))


def find_resource(value):
    if not value:
        return None
    value = value.rstrip('/')
    return value if value in RESOURCES else None


# ---------- 클라이언트 식별 (CIMD, DCR) ----------

def valid_redirect_uri(uri):
    parsed = urlparse(uri or '')
    if parsed.fragment or not parsed.netloc:
        return False
    if parsed.scheme == 'https':
        return True
    # 로컬 개발 도구(MCP Inspector 등)를 위해 루프백 http만 허용합니다.
    return parsed.scheme == 'http' and parsed.hostname in ('localhost', '127.0.0.1', '::1')


def fetch_cimd(client_id):
    parsed = urlparse(client_id)
    host = (parsed.hostname or '').lower()
    if parsed.scheme != 'https' or not any(host == allowed or host.endswith('.' + allowed) for allowed in CIMD_HOSTS):
        raise OAuthError('invalid_client', '허용되지 않은 클라이언트 메타데이터 주소입니다.', 401)
    now = time.monotonic()
    with cimd_lock:
        cached = cimd_cache.get(client_id)
        if cached and now - cached[0] < CIMD_CACHE_SECONDS:
            return cached[1]
    try:
        request = HttpRequest(client_id, headers={'Accept': 'application/json', 'User-Agent': 'dmnkx-oauth/1.0'})
        with urlopen(request, timeout=5) as response:
            document = json.loads(response.read(CIMD_MAX_BYTES + 1)[:CIMD_MAX_BYTES + 1])
    except (OSError, ValueError):
        raise OAuthError('invalid_client', '클라이언트 메타데이터 문서를 가져오지 못했습니다.', 401) from None
    redirect_uris = document.get('redirect_uris') if isinstance(document, dict) else None
    if document.get('client_id') != client_id or not isinstance(redirect_uris, list) or not redirect_uris:
        raise OAuthError('invalid_client', '클라이언트 메타데이터 문서가 올바르지 않습니다.', 401)
    client = {
        'client_id': client_id,
        'client_name': str(document.get('client_name') or host),
        'redirect_uris': [uri for uri in redirect_uris if isinstance(uri, str) and valid_redirect_uri(uri)],
    }
    with cimd_lock:
        cimd_cache[client_id] = (now, client)
    return client


def resolve_client(client_id):
    if not client_id:
        raise OAuthError('invalid_request', 'client_id가 필요합니다.')
    if client_id.startswith('https://'):
        return fetch_cimd(client_id)
    claims = verify(client_id, 'client')
    if not claims:
        raise OAuthError('invalid_client', '알 수 없는 클라이언트입니다.', 401)
    return {'client_id': client_id, 'client_name': claims.get('name') or 'MCP 클라이언트',
            'redirect_uris': claims.get('redirect_uris') or []}


# ---------- 엔드포인트 ----------

router = APIRouter()


def oauth_error(error):
    return JSONResponse({'error': error.error, 'error_description': error.description},
                        status_code=error.status, headers=no_store)


def all_scopes():
    return sorted({scope for resource in RESOURCES.values() for scope in resource['scopes']})


@router.get('/.well-known/oauth-protected-resource')
@router.get('/.well-known/oauth-protected-resource/{path:path}')
def resource_metadata(path: str = ''):
    # 경로가 없으면 이전 주소(/mcp)의 메타데이터를 돌려줍니다.
    resource = find_resource(f'{ISSUER}/{path or "mcp"}')
    if resource is None:
        return JSONResponse({'error': 'not_found'}, status_code=404)
    entry = RESOURCES[resource]
    return JSONResponse({
        'resource': resource,
        'authorization_servers': [ISSUER],
        'scopes_supported': entry['scopes'],
        'bearer_methods_supported': ['header'],
        'resource_name': f"DMNKX {entry['name']} MCP",
    }, headers={'Cache-Control': 'no-cache'})


@router.get('/.well-known/oauth-authorization-server')
@router.get('/.well-known/oauth-authorization-server/{path:path}')
@router.get('/.well-known/openid-configuration')
def server_metadata(path: str = ''):
    return JSONResponse({
        'issuer': ISSUER,
        'authorization_endpoint': f'{ISSUER}/oauth/authorize',
        'token_endpoint': f'{ISSUER}/oauth/token',
        'registration_endpoint': f'{ISSUER}/oauth/register',
        'scopes_supported': all_scopes(),
        'response_types_supported': ['code'],
        'response_modes_supported': ['query'],
        'grant_types_supported': ['authorization_code', 'refresh_token'],
        'code_challenge_methods_supported': ['S256'],
        'token_endpoint_auth_methods_supported': ['none'],
        'client_id_metadata_document_supported': True,
        'authorization_response_iss_parameter_supported': True,
    }, headers={'Cache-Control': 'no-cache'})


@router.post('/oauth/register')
async def register(request: Request):
    if not SIGNING_KEY:
        return oauth_error(OAuthError('temporarily_unavailable', 'OAuth 서명 키가 설정되지 않았습니다.', 503))
    try:
        body = await request.json()
    except ValueError:
        body = None
    redirect_uris = body.get('redirect_uris') if isinstance(body, dict) else None
    if (not isinstance(redirect_uris, list) or not 1 <= len(redirect_uris) <= 10
            or not all(isinstance(uri, str) and len(uri) <= 2000 and valid_redirect_uri(uri) for uri in redirect_uris)):
        return oauth_error(OAuthError('invalid_redirect_uri', 'https(또는 로컬 http) 리디렉트 주소가 1~10개 필요합니다.'))
    name = str(body.get('client_name') or 'MCP 클라이언트')[:100]
    # 등록 정보를 저장하지 않고 서명해 client_id로 돌려줍니다. 공개 클라이언트라 비밀값은 없습니다.
    client_id = sign({'name': name, 'redirect_uris': redirect_uris}, 'client', 10 * 365 * 24 * 3600)
    return JSONResponse({
        'client_id': client_id,
        'client_id_issued_at': int(time.time()),
        'client_name': name,
        'redirect_uris': redirect_uris,
        'token_endpoint_auth_method': 'none',
        'grant_types': ['authorization_code', 'refresh_token'],
        'response_types': ['code'],
        'scope': ' '.join(all_scopes()),
    }, status_code=201, headers=no_store)


def redirect_with(redirect_uri, params):
    separator = '&' if urlparse(redirect_uri).query else '?'
    return RedirectResponse(redirect_uri + separator + urlencode({**params, 'iss': ISSUER}), status_code=302,
                            headers=no_store)


def page(title, body, status=200):
    document = f'''<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{html.escape(title)} · DMNKX</title>
<style>
:root {{ color-scheme: dark; font: 15px/1.6 system-ui, -apple-system, "Segoe UI", "Noto Sans KR", sans-serif; }}
body {{ margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 1rem; background: #1f1f1f; color: #cccccc; }}
main {{ width: min(28rem, 100%); padding: 1.5rem; border: 1px solid #2b2b2b; border-top: 2px solid #0078d4; border-radius: 6px; background: #181818; }}
h1 {{ margin: 0 0 1rem; color: #fff; font-size: 1.125rem; font-weight: 600; }}
dl {{ display: grid; grid-template-columns: auto 1fr; gap: .35rem 1rem; margin: 0 0 1.25rem; font-size: .875rem; }}
dt {{ color: #9d9d9d; }} dd {{ margin: 0; color: #fff; overflow-wrap: anywhere; }}
code {{ font-family: "Cascadia Code", Consolas, monospace; color: #9cdcfe; }}
label {{ display: block; margin-bottom: .4rem; font-size: .875rem; }}
input {{ width: 100%; box-sizing: border-box; padding: .6rem .75rem; border: 1px solid #3c3c3c; border-radius: 3px; background: #313131; color: #fff; font: 1.125rem "Cascadia Code", Consolas, monospace; letter-spacing: .25em; }}
input:focus {{ outline: 0; border-color: #0078d4; }}
.actions {{ display: flex; justify-content: flex-end; gap: .5rem; margin-top: 1.25rem; }}
button {{ padding: .5rem 1rem; border: 1px solid #3c3c3c; border-radius: 3px; background: transparent; color: #ccc; font: inherit; cursor: pointer; }}
button.primary {{ border-color: #0078d4; background: #0078d4; color: #fff; }}
.note {{ margin: 0 0 1rem; color: #9d9d9d; font-size: .8125rem; }}
.error {{ margin: 0 0 1rem; color: #f48771; font-size: .875rem; }}
</style></head><body><main>{body}</main></body></html>'''
    return HTMLResponse(document, status_code=status, headers={
        **no_store,
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
    })


def error_page(message, status=400):
    return page('인증 오류', f'<h1>인증 요청을 처리할 수 없습니다</h1><p class="error">{html.escape(message)}</p>', status)


def consent_page(request_token, client, redirect_uri, resource, scope, error=None, status=200):
    host = urlparse(redirect_uri).hostname or redirect_uri
    entry = RESOURCES[resource]
    error_html = f'<p class="error" role="alert">{html.escape(error)}</p>' if error else ''
    body = f'''<h1>MCP 연결 승인</h1>
<dl><dt>앱</dt><dd>{html.escape(client["client_name"])}</dd>
<dt>돌아갈 주소</dt><dd><code>{html.escape(host)}</code></dd>
<dt>서비스</dt><dd>{html.escape(entry["name"])}</dd>
<dt>권한</dt><dd><code>{html.escape(scope)}</code></dd>
<dt>리소스</dt><dd><code>{html.escape(resource)}</code></dd></dl>
<p class="note">{html.escape(entry["description"])}</p>
{error_html}
<form method="post" action="/oauth/authorize">
<input type="hidden" name="request" value="{html.escape(request_token)}">
<label for="code">대시보드 관리자 OTP 6자리</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{{6}}" maxlength="6" autofocus>
<div class="actions"><button type="submit" name="action" value="deny">거부</button>
<button class="primary" type="submit" name="action" value="approve">승인</button></div>
</form>'''
    return page('MCP 연결 승인', body, status)


@router.get('/oauth/authorize')
def authorize(request: Request):
    if not SIGNING_KEY:
        return error_page('OAuth 서명 키가 설정되지 않았습니다.', 503)
    query = request.query_params
    try:
        client = resolve_client(query.get('client_id'))
    except OAuthError as error:
        return error_page(error.description, error.status)
    redirect_uri = query.get('redirect_uri') or (client['redirect_uris'][0] if len(client['redirect_uris']) == 1 else '')
    # 리디렉트 주소를 확인하기 전에는 오류를 리디렉트로 돌려보내지 않습니다(오픈 리디렉트 방지).
    if redirect_uri not in client['redirect_uris']:
        return error_page('등록되지 않은 리디렉트 주소입니다.')
    state = query.get('state')
    extra = {'state': state} if state else {}
    if query.get('response_type') != 'code':
        return redirect_with(redirect_uri, {'error': 'unsupported_response_type', **extra})
    challenge, method = query.get('code_challenge') or '', query.get('code_challenge_method') or ''
    if method != 'S256' or not re.fullmatch(r'[A-Za-z0-9_-]{43}', challenge):
        return redirect_with(redirect_uri, {'error': 'invalid_request',
                                            'error_description': 'PKCE(S256) code_challenge가 필요합니다.', **extra})
    # resource가 없으면 이전 주소(/mcp)로 간주합니다.
    resource = find_resource(query.get('resource') or f'{ISSUER}/mcp')
    if resource is None:
        return redirect_with(redirect_uri, {'error': 'invalid_target', **extra})
    allowed = set(RESOURCES[resource]['scopes'])
    requested = set((query.get('scope') or '').split())
    if not requested <= allowed | EXTRA_SCOPES:
        return redirect_with(redirect_uri, {'error': 'invalid_scope', **extra})
    scope = ' '.join(sorted(requested & allowed or allowed))
    # 승인 화면의 입력값을 서명해 두어, 폼을 보낼 때 요청 내용을 바꾸지 못하게 합니다.
    request_token = sign({'client_id': client['client_id'], 'redirect_uri': redirect_uri, 'state': state,
                          'code_challenge': challenge, 'scope': scope, 'resource': resource},
                         'authreq', REQUEST_SECONDS)
    return consent_page(request_token, client, redirect_uri, resource, scope)


@router.post('/oauth/authorize')
async def approve(request: Request):
    if not SIGNING_KEY:
        return error_page('OAuth 서명 키가 설정되지 않았습니다.', 503)
    form = {key: values[0] for key, values in parse_qs((await request.body()).decode('utf-8', 'replace')).items()}
    claims = verify(form.get('request'), 'authreq')
    if not claims:
        return error_page('승인 요청이 만료되었거나 올바르지 않습니다. 앱에서 다시 연결하세요.')
    redirect_uri, state = claims['redirect_uri'], claims.get('state')
    extra = {'state': state} if state else {}
    if form.get('action') != 'approve':
        return redirect_with(redirect_uri, {'error': 'access_denied', **extra})
    resource = find_resource(claims.get('resource'))
    if resource is None:
        return error_page('알 수 없는 MCP 서비스입니다.')
    try:
        client = resolve_client(claims['client_id'])
    except OAuthError as error:
        return error_page(error.description, error.status)
    failure = verify_otp(form.get('code', '').strip()) if verify_otp else (503, 'OTP 확인 기능이 준비되지 않았습니다.')
    if failure:
        status, detail = failure
        return consent_page(form['request'], client, redirect_uri, resource, claims['scope'], detail, status)
    code = sign({'client_id': claims['client_id'], 'redirect_uri': redirect_uri, 'resource': resource,
                 'code_challenge': claims['code_challenge'], 'scope': claims['scope']}, 'code', CODE_SECONDS)
    return redirect_with(redirect_uri, {'code': code, **extra})


def issue_tokens(client_id, scope, resource):
    claims = {'aud': resource, 'client_id': client_id, 'scope': scope, 'sub': 'dmnkx-admin'}
    access = sign(claims, 'access', ACCESS_SECONDS)
    refresh = sign(claims, 'refresh', REFRESH_SECONDS)
    return JSONResponse({'access_token': access, 'token_type': 'Bearer', 'expires_in': ACCESS_SECONDS,
                         'refresh_token': refresh, 'scope': scope}, headers=no_store)


@router.post('/oauth/token')
async def token(request: Request):
    if not SIGNING_KEY:
        return oauth_error(OAuthError('temporarily_unavailable', 'OAuth 서명 키가 설정되지 않았습니다.', 503))
    form = {key: values[0] for key, values in parse_qs((await request.body()).decode('utf-8', 'replace')).items()}
    try:
        if form.get('client_secret') or request.headers.get('authorization'):
            # 공개 클라이언트만 지원합니다(token_endpoint_auth_method=none).
            raise OAuthError('invalid_client', '이 서버는 공개 클라이언트(PKCE)만 지원합니다.', 401)
        requested_resource = form.get('resource', '').rstrip('/') or None
        grant = form.get('grant_type')
        if grant == 'authorization_code':
            claims = verify(form.get('code'), 'code')
            if not claims:
                raise OAuthError('invalid_grant', '인가 코드가 만료되었거나 올바르지 않습니다.')
            if form.get('client_id') != claims['client_id'] or form.get('redirect_uri') != claims['redirect_uri']:
                raise OAuthError('invalid_grant', 'client_id 또는 redirect_uri가 인가 요청과 다릅니다.')
            verifier = form.get('code_verifier') or ''
            if not re.fullmatch(r'[A-Za-z0-9._~-]{43,128}', verifier) or not hmac.compare_digest(
                    b64encode(hashlib.sha256(verifier.encode()).digest()), claims['code_challenge']):
                raise OAuthError('invalid_grant', 'PKCE code_verifier가 맞지 않습니다.')
            resource = find_resource(claims.get('resource'))
            if resource is None or (requested_resource and requested_resource != resource):
                raise OAuthError('invalid_target', '인가 요청과 다른 리소스입니다.')
            if not use_once(claims):
                raise OAuthError('invalid_grant', '이미 사용한 인가 코드입니다.')
            return issue_tokens(claims['client_id'], claims['scope'], resource)
        if grant == 'refresh_token':
            claims = verify(form.get('refresh_token'), 'refresh')
            resource = find_resource(claims.get('aud')) if claims else None
            if resource is None:
                raise OAuthError('invalid_grant', '갱신 토큰이 만료되었거나 올바르지 않습니다.')
            if requested_resource and requested_resource != resource:
                raise OAuthError('invalid_target', '갱신 토큰과 다른 리소스입니다.')
            if form.get('client_id') and form['client_id'] != claims['client_id']:
                raise OAuthError('invalid_grant', 'client_id가 갱신 토큰과 다릅니다.')
            if not use_once(claims):
                raise OAuthError('invalid_grant', '이미 사용한 갱신 토큰입니다.')
            return issue_tokens(claims['client_id'], claims['scope'], resource)
        raise OAuthError('unsupported_grant_type', 'authorization_code 또는 refresh_token만 지원합니다.')
    except OAuthError as error:
        return oauth_error(error)
