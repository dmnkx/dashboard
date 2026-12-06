"""Dropbox 파일 MCP 서버 (https://dmnkx.com/mcp/dropbox).

Dropbox의 지정 폴더(ROOT, 기본 /Claude) 안의 파일만 조회하고 텍스트 파일을 저장합니다.
앱 권한이 Dropbox 전체여도 이 폴더 밖은 서버가 경로 단계에서 막습니다.
삭제·이동·공유 링크 기능은 만들지 않습니다. 인증은 Toss MCP와 같은 고정 Bearer 토큰 또는 이 서비스용 OAuth 토큰입니다.
Dropbox 자격 증명(앱 키, 갱신 토큰)은 비밀 볼륨에서 읽습니다. 앱 시크릿은 쓰지 않는 PKCE 방식입니다.
"""

import asyncio
import contextlib
import json
import os
import time

import httpx

import oauth
import toss_mcp
from mcp import types
from mcp.server.lowlevel import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings

API = 'https://api.dropboxapi.com'
CONTENT = 'https://content.dropboxapi.com'
SCOPES = ['dropbox:files']
CONSENT = '승인하면 이 앱이 Dropbox의 지정 폴더(Claude) 안에서 파일 목록을 보고, 파일을 읽고, 텍스트 파일을 저장할 수 있습니다. 삭제는 할 수 없습니다.'
RESOURCE = oauth.register_resource('/mcp/dropbox', SCOPES, 'Dropbox 파일', CONSENT)
MAX_RESULT_CHARS = 100_000
MAX_READ_BYTES = 2_000_000
MAX_WRITE_BYTES = 5_000_000

APP_KEY = toss_mcp.read_secret('dropbox-app-key')
REFRESH_TOKEN = toss_mcp.read_secret('dropbox-refresh-token')


class DropboxError(Exception):
    pass


ROOT = '/' + (os.environ.get('DASHBOARD_DROPBOX_ROOT') or 'Claude').strip().strip('/')


def normalize(path):
    """호출자가 준 경로(ROOT 기준)를 Dropbox 전체 경로로 바꿉니다. 빈 값과 '/'는 ROOT 자체입니다."""
    path = (path or '').strip().replace('\\', '/')
    if any(part in ('.', '..') for part in path.split('/')):
        raise DropboxError('경로에 . 또는 .. 을 쓸 수 없습니다.')
    path = path.strip('/')
    return f'{ROOT}/{path}' if path else ROOT


def relative(full):
    """Dropbox 전체 경로를 ROOT 기준 경로로 돌려줍니다. ROOT 밖이면 숨깁니다."""
    if not full:
        return None
    if full.lower() == ROOT.lower():
        return '/'
    if full.lower().startswith(ROOT.lower() + '/'):
        return full[len(ROOT):]
    return None


class DropboxClient:
    def __init__(self, transport=None):
        self.token = None
        self.expires_at = 0.0
        self.lock = asyncio.Lock()
        self.http = None
        self.transport = transport

    def client(self):
        if self.http is None:
            self.http = httpx.AsyncClient(timeout=30, transport=self.transport)
        return self.http

    async def access_token(self, refresh=False):
        if not APP_KEY or not REFRESH_TOKEN:
            raise DropboxError('Dropbox 자격 증명이 설정되지 않았습니다. 서버 비밀 설정에 앱 키와 갱신 토큰을 넣고 '
                               '서버에서 ./deploy.sh restart를 실행하세요.')
        async with self.lock:
            if not refresh and self.token and time.time() < self.expires_at - 60:
                return self.token
            response = await self.client().post(f'{API}/oauth2/token', data={
                'grant_type': 'refresh_token', 'refresh_token': REFRESH_TOKEN, 'client_id': APP_KEY})
            if response.status_code != 200:
                raise DropboxError(f'Dropbox 토큰 갱신 실패 (HTTP {response.status_code}): {error_text(response)}')
            body = response.json()
            self.token = body['access_token']
            self.expires_at = time.time() + int(body.get('expires_in', 14400))
            return self.token

    async def call(self, method, url, **kwargs):
        refreshed = waited = False
        while True:
            token = await self.access_token()
            headers = {**kwargs.pop('headers', {}), 'Authorization': f'Bearer {token}'}
            response = await self.client().request(method, url, headers=headers, **kwargs)
            if response.status_code == 401 and not refreshed:
                refreshed = True
                await self.access_token(refresh=True)
                continue
            if response.status_code == 429 and not waited:
                waited = True
                await asyncio.sleep(min(float(response.headers.get('Retry-After') or 1), 3))
                continue
            if response.status_code >= 400:
                raise DropboxError(f'Dropbox API 오류 (HTTP {response.status_code}): {error_text(response)}')
            return response

    async def rpc(self, endpoint, body):
        return (await self.call('POST', f'{API}/2/{endpoint}', json=body)).json()

    async def download(self, path):
        response = await self.call('POST', f'{CONTENT}/2/files/download',
                                   headers={'Dropbox-API-Arg': json.dumps({'path': path})})
        meta = json.loads(response.headers.get('dropbox-api-result') or '{}')
        return meta, response.content

    async def upload(self, path, data, overwrite):
        mode = 'overwrite' if overwrite else 'add'
        response = await self.call('POST', f'{CONTENT}/2/files/upload', content=data, headers={
            'Dropbox-API-Arg': json.dumps({'path': path, 'mode': mode, 'autorename': False, 'mute': True}),
            'Content-Type': 'application/octet-stream'})
        return response.json()


def error_text(response):
    try:
        body = response.json()
    except ValueError:
        return response.text[:300]
    if isinstance(body, dict):
        return str(body.get('error_summary') or body.get('error_description') or body.get('error') or body)[:300]
    return str(body)[:300]


def brief(entry):
    kind = entry.get('.tag')
    item = {'type': kind, 'path': relative(entry.get('path_display')), 'name': entry.get('name')}
    if kind == 'file':
        item.update(size=entry.get('size'), modified=entry.get('server_modified'))
    return item


dropbox = DropboxClient()

# ---------- MCP 서버 ----------

def schema(properties, required=()):
    return {'type': 'object', 'properties': properties, 'required': list(required), 'additionalProperties': False}


PATH = {'type': 'string', 'description': f"허용 폴더({ROOT}) 기준 경로. 예: /notes/memo.txt. 비우거나 '/'는 허용 폴더 루트."}
TOOLS = [
    types.Tool(name='dropbox_list_folder', description='폴더의 파일·하위 폴더 목록을 봅니다.', inputSchema=schema({
        'path': PATH, 'recursive': {'type': 'boolean', 'description': '하위 폴더까지 모두 (기본 false)'},
        'limit': {'type': 'integer', 'description': '최대 항목 수 (기본 100, 최대 500)'}})),
    types.Tool(name='dropbox_search', description='파일 이름과 내용으로 검색합니다.', inputSchema=schema({
        'query': {'type': 'string', 'description': '검색어'}, 'path': PATH,
        'limit': {'type': 'integer', 'description': '최대 결과 수 (기본 20, 최대 100)'}}, ['query'])),
    types.Tool(name='dropbox_get_metadata', description='파일 또는 폴더의 정보(크기, 수정 시각)를 봅니다.',
               inputSchema=schema({'path': PATH}, ['path'])),
    types.Tool(name='dropbox_read_file', description=f'텍스트 파일을 읽습니다. {MAX_READ_BYTES // 1_000_000}MB를 넘거나 '
               '텍스트가 아닌 파일은 내용을 돌려주지 않고 정보만 알려 줍니다.', inputSchema=schema({'path': PATH}, ['path'])),
    types.Tool(name='dropbox_write_file', description='텍스트 파일을 저장합니다. 같은 이름이 있으면 overwrite가 true일 때만 '
               '덮어씁니다(Dropbox가 이전 버전을 보관합니다).', inputSchema=schema({
        'path': PATH, 'content': {'type': 'string', 'description': '파일 내용(UTF-8 텍스트)'},
        'overwrite': {'type': 'boolean', 'description': '기존 파일 덮어쓰기 (기본 false)'}}, ['path', 'content'])),
    types.Tool(name='dropbox_create_folder', description='폴더를 만듭니다(상위 폴더는 자동으로 만들어집니다).',
               inputSchema=schema({'path': PATH}, ['path'])),
]

server = Server(
    'dmnkx-dropbox',
    version='1.0.0',
    instructions=f'Dropbox의 {ROOT} 폴더 안에서만 파일을 조회하고 텍스트 파일을 저장합니다. 경로는 이 폴더 기준이며 삭제·이동은 지원하지 않습니다.',
)


@server.list_tools()
async def list_tools():
    return TOOLS


def as_text(value):
    text = json.dumps(value, ensure_ascii=False, indent=1)
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + '\n… (응답이 길어 잘렸습니다. limit이나 path로 범위를 줄이세요.)'
    return [types.TextContent(type='text', text=text)]


@server.call_tool()
async def call_tool(name, arguments):
    args = dict(arguments or {})
    if name == 'dropbox_list_folder':
        limit = max(1, min(int(args.get('limit') or 100), 500))
        path = normalize(args.get('path'))
        try:
            result = await dropbox.rpc('files/list_folder', {
                'path': path, 'recursive': bool(args.get('recursive')), 'limit': limit})
        except DropboxError as error:
            if path == ROOT and 'not_found' in str(error):
                return as_text({'entries': [], 'hasMore': False, 'note': f'{ROOT} 폴더가 아직 없습니다. 파일을 저장하면 만들어집니다.'})
            raise
        entries = [brief(e) for e in result['entries'] if relative(e.get('path_display'))]
        return as_text({'entries': entries, 'hasMore': result.get('has_more', False)})
    if name == 'dropbox_search':
        limit = max(1, min(int(args.get('limit') or 20), 100))
        body = {'query': str(args['query']), 'options': {'max_results': limit, 'path': normalize(args.get('path'))}}
        try:
            result = await dropbox.rpc('files/search_v2', body)
        except DropboxError as error:
            if 'not_found' in str(error):
                return as_text({'matches': [], 'hasMore': False})
            raise
        found = [brief(m['metadata']['metadata']) for m in result.get('matches', [])
                 if 'metadata' in m.get('metadata', {}) and relative(m['metadata']['metadata'].get('path_display'))]
        return as_text({'matches': found, 'hasMore': result.get('has_more', False)})
    if name == 'dropbox_get_metadata':
        return as_text(brief(await dropbox.rpc('files/get_metadata', {'path': normalize(args['path'])})))
    if name == 'dropbox_read_file':
        path = normalize(args['path'])
        meta = await dropbox.rpc('files/get_metadata', {'path': path})
        if meta.get('.tag') != 'file':
            raise DropboxError('파일이 아닙니다. dropbox_list_folder로 목록을 보세요.')
        if meta.get('size', 0) > MAX_READ_BYTES:
            return as_text({**brief(meta), 'note': f'{MAX_READ_BYTES // 1_000_000}MB를 넘어 내용을 읽지 않았습니다.'})
        _, data = await dropbox.download(path)
        try:
            text = data.decode('utf-8')
        except UnicodeDecodeError:
            return as_text({**brief(meta), 'note': '텍스트(UTF-8) 파일이 아니라 내용을 읽지 않았습니다.'})
        if len(text) > MAX_RESULT_CHARS:
            text = text[:MAX_RESULT_CHARS] + '\n… (내용이 길어 잘렸습니다.)'
        return [types.TextContent(type='text', text=text)]
    if name == 'dropbox_write_file':
        path = normalize(args['path'])
        if path == ROOT:
            raise DropboxError('파일 경로가 필요합니다.')
        data = str(args['content']).encode('utf-8')
        if len(data) > MAX_WRITE_BYTES:
            raise DropboxError(f'{MAX_WRITE_BYTES // 1_000_000}MB를 넘는 내용은 저장할 수 없습니다.')
        return as_text(brief(await dropbox.upload(path, data, bool(args.get('overwrite')))))
    if name == 'dropbox_create_folder':
        path = normalize(args['path'])
        if path == ROOT:
            raise DropboxError('폴더 경로가 필요합니다.')
        result = await dropbox.rpc('files/create_folder_v2', {'path': path, 'autorename': False})
        return as_text(brief({**result['metadata'], '.tag': 'folder'}))
    raise DropboxError(f'알 수 없는 도구입니다: {name}')


session_manager = StreamableHTTPSessionManager(
    app=server,
    json_response=True,
    stateless=True,
    security_settings=TransportSecuritySettings(enable_dns_rebinding_protection=True,
                                                allowed_hosts=toss_mcp.ALLOWED_HOSTS, allowed_origins=[]),
)


@contextlib.asynccontextmanager
async def lifespan(_app):
    async with session_manager.run():
        try:
            yield
        finally:
            if dropbox.http is not None:
                await dropbox.http.aclose()


endpoint = toss_mcp.McpEndpoint(RESOURCE, session_manager)
