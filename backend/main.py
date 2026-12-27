import base64
import binascii
import contextlib
import errno
import hmac
import ipaddress
import html
import json
import os
import re
import secrets
import shutil
import socket
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from http.client import HTTPException
from pathlib import Path
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, parse_qsl, quote, urlencode, urlparse, urlunparse
from urllib.request import Request as HttpRequest, urlopen
from xml.etree import ElementTree

import httpx
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from starlette.background import BackgroundTask
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.routing import Route

import oauth
import dropbox_mcp
import kakao_mcp
import activity
import push
import history
import market
import sky
import techfeeds
import weather
import toss_mcp

PROC = Path(os.environ.get('DASHBOARD_PROC', '/proc'))
DISK = Path(os.environ.get('DASHBOARD_DISK', Path.cwd()))
DIST = Path(__file__).with_name('dist')
PORTFOLIO = Path(__file__).with_name('portfolio')
PORTFOLIO_THEME = Path(__file__).with_name('portfolio-theme.css')
SERVICE_HOST = os.environ.get('DASHBOARD_SERVICE_HOST')
PUBLIC_IP_HOST = os.environ.get('DASHBOARD_PUBLIC_IP_HOST')
SERVICES = {
    'postgresql': (os.environ.get('DASHBOARD_POSTGRES_HOST', '127.0.0.1'), 5432),
    'proxy': (os.environ.get('DASHBOARD_PROXY_HOST', '127.0.0.1'), 81),
    'portainer': (os.environ.get('DASHBOARD_PORTAINER_HOST', '127.0.0.1'), 9443),
}

@contextlib.asynccontextmanager
async def mcp_lifespan(app_):
    async with toss_mcp.lifespan(app_), dropbox_mcp.lifespan(app_), kakao_mcp.lifespan(app_):
        yield


app = FastAPI(title='MINIPC Dashboard', docs_url=None, redoc_url=None, openapi_url=None, lifespan=mcp_lifespan)


# 모든 응답에 기본 보안 헤더를 붙입니다. 이미 같은 헤더가 있으면 덮어쓰지 않습니다.
# 스트림(SSE 등)을 깨지 않도록 BaseHTTPMiddleware 대신 순수 ASGI로 응답 시작 메시지만 고칩니다.
# CSP는 인라인 스타일과 포트폴리오 iframe 때문에 전체 정책 대신 안전한 지시문만 둡니다.
SECURITY_HEADERS = [
    (b'strict-transport-security', b'max-age=31536000'),
    (b'x-content-type-options', b'nosniff'),
    (b'x-frame-options', b'SAMEORIGIN'),
    (b'referrer-policy', b'strict-origin-when-cross-origin'),
    (b'permissions-policy', b'camera=(), microphone=(), geolocation=(), payment=(), usb=()'),
    (b'content-security-policy', b"frame-ancestors 'self'; base-uri 'self'; object-src 'none'"),
]


class SecurityHeaders:
    def __init__(self, app_):
        self.app = app_

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message['type'] == 'http.response.start':
                present = {name.lower() for name, _ in message.get('headers', [])}
                message['headers'] = [*message.get('headers', []),
                                      *[(name, value) for name, value in SECURITY_HEADERS if name not in present]]
            await send(message)

        await self.app(scope, receive, send_with_headers)


app.add_middleware(SecurityHeaders)
# MCP 서버는 서비스별 경로(/mcp/<서비스>)에 둡니다. Streamable HTTP, Bearer 토큰(고정 또는 OAuth) 인증.
app.router.routes.append(Route('/mcp/toss', toss_mcp.endpoint))
app.router.routes.append(Route('/mcp/dropbox', dropbox_mcp.endpoint))
app.router.routes.append(Route('/mcp/kakao', kakao_mcp.endpoint))
market.warm()
weather.warm()
sky.warm()
# ChatGPT 등 원격 MCP 클라이언트용 OAuth 2.1 (관리자 OTP로 승인)
app.include_router(oauth.router)

OTP_FILE = Path('/run/dashboard-secrets/totp')
ADMIN_COOKIE = 'dashboard_admin'
SESSION_SECONDS = 3600
ATTEMPT_LIMIT = 5
ATTEMPT_WINDOW = 60
admin_lock = Lock()
admin_sessions = {}
otp_attempts = []
last_accepted_step = -1
no_store = {'Cache-Control': 'no-store'}


def load_otp_secret():
    try:
        encoded = OTP_FILE.read_text().strip()
        # 일회용 암호 필드는 otpauth:// URI일 수 있으므로 secret 값만 꺼냅니다.
        if encoded.startswith('otpauth://'):
            encoded = parse_qs(urlparse(encoded).query).get('secret', [''])[0]
        encoded = encoded.replace(' ', '').upper()
        decoded = base64.b32decode(encoded + '=' * (-len(encoded) % 8))
        return decoded if len(decoded) >= 16 else None
    except (OSError, ValueError, binascii.Error):
        return None


otp_secret = load_otp_secret()

TODOIST_FILE = Path('/run/dashboard-secrets/todoist')
TODOIST_API = 'https://api.todoist.com/api/v1'
# 관리자는 TODOIST_FILTER, 방문자는 TODOIST_PUBLIC_FILTER에 맞는 할 일만 받습니다.
TODOIST_FILTER = os.environ.get('DASHBOARD_TODOIST_FILTER') or 'today | overdue'
TODOIST_PUBLIC_FILTER = os.environ.get('DASHBOARD_TODOIST_PUBLIC_FILTER') or '(today | overdue) & @공개'
TODOIST_TASK_SECONDS = 30
TODOIST_PROJECT_SECONDS = 300
TODOIST_MAX_PAGES = 5
# 완료 열에 보여 줄 기간(일)과 최대 개수입니다. Todoist 완료 목록 조회는 최대 3개월 범위만 받습니다.
TODOIST_COMPLETED_DAYS = 14
TODOIST_COMPLETED_LIMIT = 100
TODOIST_PUBLIC_LABEL = '공개'
TODOIST_TASK_ID = re.compile(r'^[0-9A-Za-z_-]{1,64}$')
todoist_lock = Lock()
todoist_cache = {}


def load_todoist_token():
    try:
        token = TODOIST_FILE.read_text().strip()
        return token or None
    except OSError:
        return None


todoist_token = load_todoist_token()


class TodoistError(Exception):
    def __init__(self, detail, status_code=502):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def todoist_request(path, params=None, method='GET', body=None):
    url = f'{TODOIST_API}{path}' + (f'?{urlencode(params)}' if params else '')
    headers = {'Authorization': f'Bearer {todoist_token}'}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    request = HttpRequest(url, data=data, method=method, headers=headers)
    try:
        with urlopen(request, timeout=8) as response:
            body = response.read()
    except HTTPError as error:
        if error.code in (401, 403):
            raise TodoistError('Todoist 토큰이 거부되었습니다. 토큰을 확인하세요.') from None
        if error.code == 404:
            raise TodoistError('Todoist에서 해당 할 일을 찾지 못했습니다.', 404) from None
        if error.code == 429:
            raise TodoistError('Todoist 요청 한도를 넘었습니다. 잠시 후 다시 시도하세요.', 429) from None
        raise TodoistError(f'Todoist 응답 오류 (HTTP {error.code})') from None
    except (URLError, TimeoutError, OSError):
        raise TodoistError('Todoist에 연결하지 못했습니다.') from None
    return json.loads(body) if body else None


def todoist_paginated(path, params=None):
    results, cursor = [], None
    for _ in range(TODOIST_MAX_PAGES):
        page = todoist_request(path, {**(params or {}), 'limit': 200, **({'cursor': cursor} if cursor else {})})
        results.extend(page.get('results', []))
        cursor = page.get('next_cursor')
        if not cursor:
            break
    return results


def todoist_cached(key, seconds, load):
    now = time.monotonic()
    with todoist_lock:
        cached = todoist_cache.get(key)
        if cached and now - cached[0] < seconds:
            return cached[1]
    value = load()
    with todoist_lock:
        todoist_cache[key] = (now, value)
    return value


def todoist_filter_tasks(query):
    return todoist_cached(('tasks', query), TODOIST_TASK_SECONDS,
                          lambda: todoist_paginated('/tasks/filter', {'query': query}))


def todoist_task_view(task, projects, public_ids):
    due = task.get('due') or None
    deadline = task.get('deadline') or None
    return {
        'id': task['id'],
        'content': task.get('content', ''),
        'description': task.get('description') or '',
        'priority': task.get('priority', 1),
        'due': due and {
            'date': due.get('date'),
            'string': due.get('string'),
            'isRecurring': bool(due.get('is_recurring')),
        },
        'deadline': deadline and deadline.get('date'),
        'project': projects.get(task.get('project_id')),
        'projectId': task.get('project_id'),
        'sectionId': task.get('section_id') or None,
        'labels': task.get('labels', []),
        'public': task['id'] in public_ids,
        'completedAt': task.get('completed_at'),
        'order': task.get('day_order', 0) if task.get('day_order', -1) >= 0 else task.get('child_order', 0),
    }


def todoist_projects():
    return todoist_cached('projects', TODOIST_PROJECT_SECONDS,
                          lambda: {project['id']: project.get('name') for project in todoist_paginated('/projects')})


def todoist_sections():
    return todoist_cached('sections', TODOIST_PROJECT_SECONDS, lambda: [
        section for section in todoist_paginated('/sections')
        if not section.get('is_archived') and not section.get('is_deleted')
    ])


def filter_project_names(query):
    # `#이름`, `##이름` 형태로 필터에 적힌 프로젝트 이름을 꺼냅니다. 빈 섹션도 칸반 열로 보여 주기 위해 씁니다.
    return {name.strip().lower() for name in re.findall(r'#{1,2}([^&|!()#]+)', query) if name.strip()}


def board_project_ids(query, tasks, projects):
    """칸반에 올라오는 프로젝트 id: 필터에 적힌 프로젝트와 할 일이 속한 프로젝트입니다."""
    names = filter_project_names(query)
    project_ids = {task.get('project_id') for task in tasks}
    project_ids |= {project_id for project_id, name in projects.items() if (name or '').lower() in names}
    return project_ids


def board_sections(project_ids, projects):
    """칸반 열이 될 섹션을 돌려줍니다."""
    sections = [section for section in todoist_sections() if section.get('project_id') in project_ids]
    # Todoist 앱과 같은 순서: section_order, 같으면 order_key(분수 인덱스 문자열) 순입니다.
    sections.sort(key=lambda section: ((projects.get(section['project_id']) or ''), section.get('section_order', 0),
                                       section.get('order_key') or ''))
    return [{'id': section['id'], 'name': section.get('name') or '', 'projectId': section['project_id'],
             'project': projects.get(section['project_id'])} for section in sections]


def todoist_completed_tasks(project_ids):
    """최근에 완료한 할 일을 완료 시각 최신순으로 돌려줍니다. 실패해도 보드는 그대로 보이게 빈 목록을 씁니다."""
    def load():
        now = datetime.now(timezone.utc)
        params = {'since': (now - timedelta(days=TODOIST_COMPLETED_DAYS)).strftime('%Y-%m-%dT%H:%M:%SZ'),
                  'until': now.strftime('%Y-%m-%dT%H:%M:%SZ'), 'limit': TODOIST_COMPLETED_LIMIT * 2}
        items = []
        for project_id in sorted(project_ids)[:TODOIST_MAX_PAGES]:
            page = todoist_request('/tasks/completed/by_completion_date', {**params, 'project_id': project_id})
            items.extend(item for item in (page or {}).get('items', []) if item.get('checked', True))
        items.sort(key=lambda item: item.get('completed_at') or '', reverse=True)
        unique, seen = [], set()
        for item in items:
            if item['id'] not in seen:
                seen.add(item['id'])
                unique.append(item)
        return unique[:TODOIST_COMPLETED_LIMIT]
    try:
        return todoist_cached(('completed', tuple(sorted(project_ids))), TODOIST_TASK_SECONDS, load)
    except TodoistError:
        return []


def read_todoist_tasks(admin):
    public_tasks = todoist_filter_tasks(TODOIST_PUBLIC_FILTER)
    tasks = todoist_filter_tasks(TODOIST_FILTER) if admin else public_tasks
    public_ids = {task['id'] for task in public_tasks}
    projects = todoist_projects()
    open_tasks = [task for task in tasks if not task.get('checked')]
    query = TODOIST_FILTER if admin else TODOIST_PUBLIC_FILTER
    project_ids = board_project_ids(query, open_tasks, projects)
    completed = todoist_completed_tasks(project_ids)
    # 방문자에게는 열려 있는 할 일과 같은 공개 범위를 씁니다. 필터가 모두 공개면 그대로, 아니면 @공개 라벨이 있는 것만 보입니다.
    if not admin and TODOIST_FILTER != TODOIST_PUBLIC_FILTER:
        completed = [task for task in completed if TODOIST_PUBLIC_LABEL in task.get('labels', [])]
    completed_public = {task['id'] for task in completed if TODOIST_PUBLIC_LABEL in task.get('labels', [])}
    return ([todoist_task_view(task, projects, public_ids) for task in open_tasks],
            board_sections(project_ids, projects),
            [todoist_task_view(task, projects, completed_public) for task in completed])


def clear_todoist_tasks():
    with todoist_lock:
        for key in [key for key in todoist_cache if key != 'projects']:
            del todoist_cache[key]


class OtpLogin(BaseModel):
    code: str = Field(pattern=r'^[0-9]{6}$')


def totp_code(secret, step):
    digest = hmac.digest(secret, step.to_bytes(8, 'big'), 'sha1')
    offset = digest[-1] & 0x0F
    number = int.from_bytes(digest[offset:offset + 4], 'big') & 0x7FFFFFFF
    return f'{number % 1_000_000:06d}'


def admin_config(expires_in):
    return {
        'expiresIn': expires_in,
        'serviceHost': SERVICE_HOST or None,
        'adminUrls': {
            'proxy': os.environ.get('DASHBOARD_PROXY_URL') or None,
            'portainer': os.environ.get('DASHBOARD_PORTAINER_URL') or None,
            'cockpit': os.environ.get('DASHBOARD_COCKPIT_URL') or None,
        },
    }


def admin_session_remaining(request):
    token = request.cookies.get(ADMIN_COOKIE)
    with admin_lock:
        remaining = int(admin_sessions.get(token, 0) - time.monotonic())
        if remaining <= 0:
            admin_sessions.pop(token, None)
    return max(remaining, 0)


def cpu_times():
    values = [int(value) for value in (PROC / 'stat').read_text().splitlines()[0].split()[1:9]]
    return sum(values), sum(values[3:5])


class CpuSampler:
    def __init__(self):
        self.lock = Lock()
        self.last_times = cpu_times()
        self.last_sample = time.monotonic()
        self.value = None

    def read(self):
        with self.lock:
            now = time.monotonic()
            if now - self.last_sample >= 1:
                total, idle = cpu_times()
                last_total, last_idle = self.last_times
                elapsed = total - last_total
                if elapsed > 0:
                    self.value = round(100 * (1 - (idle - last_idle) / elapsed), 1)
                self.last_times = (total, idle)
                self.last_sample = now
            return self.value


cpu = CpuSampler()


def accepts_connections(address):
    try:
        with socket.create_connection(address, timeout=1):
            return True
    except OSError:
        return False


def read_metrics():
    memory = dict(line.split(':', 1) for line in (PROC / 'meminfo').read_text().splitlines())
    total = int(memory['MemTotal'].split()[0]) * 1024
    available = int(memory['MemAvailable'].split()[0]) * 1024
    disk = shutil.disk_usage(DISK)
    return {
        'cpu': cpu.read(),
        'memory': {'used': total - available, 'total': total},
        'disk': {'used': disk.used, 'total': disk.total},
    }


def resolve_public_ip():
    try:
        return socket.gethostbyname(PUBLIC_IP_HOST) if PUBLIC_IP_HOST else None
    except OSError:
        return None


# 이름 조회가 막히면 연결 제한 시간(1초)이 적용되지 않아 오래 걸리므로, 병렬로 확인하고 전체에 제한 시간을 둡니다.
STATUS_DEADLINE = 2
status_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix='status')


def read_server_status(include_public_ip):
    checks = {name: status_pool.submit(accepts_connections, address) for name, address in SERVICES.items()}
    ip = status_pool.submit(resolve_public_ip) if include_public_ip else None
    deadline = time.monotonic() + STATUS_DEADLINE

    def done(future, default):
        try:
            return future.result(timeout=max(deadline - time.monotonic(), 0))
        except Exception:
            return default

    result = {
        'uptime': int(float((PROC / 'uptime').read_text().split()[0])),
        'services': {name: done(future, False) for name, future in checks.items()},
    }
    if ip:
        result['publicIp'] = done(ip, None)
    return result


@app.get('/api/metrics')
def metrics():
    return JSONResponse(read_metrics(), headers={'Cache-Control': 'no-store'})


@app.get('/api/services')
def services(request: Request):
    return JSONResponse(read_server_status(admin_session_remaining(request) > 0), headers=no_store)


@app.get('/api/status')
def status(request: Request):
    return JSONResponse({**read_metrics(), **read_server_status(admin_session_remaining(request) > 0)}, headers=no_store)


@app.get('/api/config')
def config(request: Request):
    remaining = admin_session_remaining(request)
    return JSONResponse(admin_config(remaining) if remaining > 0 else None, headers=no_store)


def verify_otp_code(code):
    """관리자 OTP를 확인합니다. 대시보드 로그인과 OAuth 승인이 재사용 방지와 시도 제한을 함께 씁니다.

    성공하면 None, 실패하면 (HTTP 상태, 안내 문구)를 돌려줍니다. 호출하는 쪽은 admin_lock을 잡지 않아야 합니다.
    """
    global last_accepted_step
    if otp_secret is None:
        return 503, '관리자 OTP가 설정되지 않았습니다.'
    if not re.fullmatch(r'[0-9]{6}', code or ''):
        return 400, '인증 앱의 6자리 코드를 입력하세요.'
    with admin_lock:
        now = time.monotonic()
        otp_attempts[:] = [attempt for attempt in otp_attempts if now - attempt < ATTEMPT_WINDOW]
        if len(otp_attempts) >= ATTEMPT_LIMIT:
            return 429, '잠시 후 다시 시도하세요.'
        step = int(time.time()) // 30
        accepted_step = next((
            candidate for candidate in (step, step - 1, step + 1)
            if candidate > last_accepted_step and hmac.compare_digest(code, totp_code(otp_secret, candidate))
        ), None)
        if accepted_step is None:
            otp_attempts.append(now)
            return 401, '유효한 새 OTP 코드를 입력하세요.'
        last_accepted_step = accepted_step
    return None


oauth.verify_otp = verify_otp_code


@app.post('/api/admin/session')
def login(body: OtpLogin, request: Request):
    failure = verify_otp_code(body.code)
    if failure:
        status, detail = failure
        return JSONResponse({'detail': detail}, status_code=status, headers=no_store)

    with admin_lock:
        now = time.monotonic()
        for token, expiration in list(admin_sessions.items()):
            if expiration <= now:
                del admin_sessions[token]
        admin_sessions.pop(request.cookies.get(ADMIN_COOKIE), None)
        token = secrets.token_urlsafe(32)
        admin_sessions[token] = now + SESSION_SECONDS

    response = JSONResponse(admin_config(SESSION_SECONDS), headers=no_store)
    response.set_cookie(ADMIN_COOKIE, token, max_age=SESSION_SECONDS, secure=True, httponly=True, samesite='strict')
    return response


@app.delete('/api/admin/session')
def logout(request: Request):
    with admin_lock:
        admin_sessions.pop(request.cookies.get(ADMIN_COOKIE), None)
    response = JSONResponse(None, headers=no_store)
    response.delete_cookie(ADMIN_COOKIE, secure=True, httponly=True, samesite='strict')
    return response


NEWS_FEED_URL = os.environ.get('DASHBOARD_NEWS_FEED_URL') or 'https://feeds.feedburner.com/geeknews-feed'
NEWS_SECONDS = 600
NEWS_RETRY_SECONDS = 60
NEWS_SUMMARY_LENGTH = 200
NEWS_MAX_BYTES = 2 * 1024 * 1024
ATOM = '{http://www.w3.org/2005/Atom}'
news_lock = Lock()
news_cache = {'fetched': 0.0, 'attempted': 0.0, 'data': None}


class TextExtractor(HTMLParser):
    skipped_tags = ('script', 'style')

    def __init__(self):
        super().__init__()
        self.parts = []
        self.skipping = 0

    def handle_data(self, data):
        if not self.skipping:
            self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag in self.skipped_tags:
            self.skipping += 1
        elif tag in ('br', 'li', 'p', 'div'):
            self.parts.append(' ')

    def handle_endtag(self, tag):
        if tag in self.skipped_tags and self.skipping:
            self.skipping -= 1


def html_to_text(markup):
    extractor = TextExtractor()
    extractor.feed(markup or '')
    extractor.close()
    return ' '.join(html.unescape(''.join(extractor.parts)).split())


def clean_link(link):
    # http(s) 링크만 허용하고 utm_* 추적 파라미터를 지웁니다.
    parsed = urlparse(link or '')
    if parsed.scheme not in ('http', 'https') or not parsed.netloc:
        return None
    query = [(key, value) for key, value in parse_qsl(parsed.query) if not key.startswith('utm_')]
    return urlunparse(parsed._replace(query=urlencode(query)))


def entry_text(entry, name):
    element = entry.find(ATOM + name)
    return (element.text or '').strip() if element is not None else ''


def parse_news(body):
    root = ElementTree.fromstring(body)
    items = []
    for entry in root.findall(ATOM + 'entry'):
        link = next((element.get('href') for element in entry.findall(ATOM + 'link')
                     if element.get('rel', 'alternate') == 'alternate'), None)
        link = clean_link(link)
        title = ' '.join(entry_text(entry, 'title').split())
        if not link or not title:
            continue
        summary = html_to_text(entry_text(entry, 'content') or entry_text(entry, 'summary'))
        if len(summary) > NEWS_SUMMARY_LENGTH:
            summary = summary[:NEWS_SUMMARY_LENGTH].rstrip() + '…'
        author = entry.find(f'{ATOM}author/{ATOM}name')
        items.append({
            'id': entry_text(entry, 'id') or link,
            'title': title,
            'link': link,
            'summary': summary,
            'author': (author.text or '').strip() if author is not None else None,
            'published': entry_text(entry, 'published') or entry_text(entry, 'updated') or None,
        })
    return {'title': ' '.join(entry_text(root, 'title').split()) or None, 'items': items}


def fetch_news():
    request = HttpRequest(NEWS_FEED_URL, headers={'User-Agent': 'MINIPC-Dashboard/1.0', 'Accept': 'application/atom+xml'})
    with urlopen(request, timeout=8) as response:
        body = response.read(NEWS_MAX_BYTES + 1)
    if len(body) > NEWS_MAX_BYTES:
        raise ValueError('feed too large')
    return parse_news(body)


@app.get('/api/news')
def news():
    now = time.monotonic()
    with news_lock:
        cached = dict(news_cache)
    fresh = cached['data'] is not None and now - cached['fetched'] < NEWS_SECONDS
    # 실패 직후에는 잠깐 다시 시도하지 않아 피드 서버에 요청이 몰리지 않게 합니다.
    retry_wait = cached['data'] is not None and now - cached['attempted'] < NEWS_RETRY_SECONDS
    error = None
    if not fresh and not retry_wait:
        try:
            data = fetch_news()
            with news_lock:
                news_cache.update(fetched=now, attempted=now, data=data)
            cached['data'], cached['fetched'] = data, now
        except (OSError, ValueError, ElementTree.ParseError, HTTPException):
            with news_lock:
                news_cache['attempted'] = now
            error = '피드를 가져오지 못했습니다.'
    elif not fresh:
        error = '피드를 가져오지 못했습니다.'
    if cached['data'] is None:
        return JSONResponse({'detail': error or '피드를 가져오지 못했습니다.'}, status_code=502, headers=no_store)
    age = int(now - cached['fetched'])
    return JSONResponse({**cached['data'], 'fetchedAgo': age, 'error': error}, headers=no_store)


PORTFOLIO_CATALOG = PORTFOLIO / 'assets' / 'js' / 'catalog.js'
PORTFOLIO_FIELDS = ('id', 'file', 'label', 'group', 'desc', 'icon')
PORTFOLIO_FILE = re.compile(r'^pages/[A-Za-z0-9_-]+\.html$')


def read_portfolio_catalog():
    # catalog.js는 `window.PORTFOLIOS = [ { id: "...", ... }, ... ];` 형식입니다.
    # 브라우저에서 실행하지 않고, 키에 따옴표를 붙여 JSON으로 읽습니다.
    source = PORTFOLIO_CATALOG.read_text()
    start, end = source.index('['), source.rindex(']') + 1
    literal = re.sub(r'([{,]\s*)([A-Za-z_]\w*)\s*:', r'\1"\2":', source[start:end])
    literal = re.sub(r',\s*([}\]])', r'\1', literal)
    items = []
    for entry in json.loads(literal):
        item = {field: str(entry.get(field) or '') for field in PORTFOLIO_FIELDS}
        if item['id'] and PORTFOLIO_FILE.match(item['file']) and (PORTFOLIO / item['file']).is_file():
            items.append(item)
    return items


PORTFOLIO_THEME_LINK = '<link rel="stylesheet" href="/portfolio-files/dashboard-theme.css" />'


@app.get('/portfolio-files/dashboard-theme.css')
def portfolio_theme():
    return FileResponse(PORTFOLIO_THEME, media_type='text/css', headers={'Cache-Control': 'no-cache'})


@app.get('/portfolio-files/pages/{name}.html')
def portfolio_page(name: str):
    # 대시보드에서 열 때만 원본 CSS 뒤에 대시보드 테마를 끼워 넣습니다. 원본 사이트는 바뀌지 않습니다.
    path = PORTFOLIO / 'pages' / f'{name}.html'
    if not re.fullmatch(r'[A-Za-z0-9_-]+', name) or not path.is_file():
        return JSONResponse({'detail': 'Not Found'}, status_code=404)
    page = path.read_text()
    index = page.lower().rfind('</head>')
    # archify로 만든 다이어그램은 자체 다크·라이트 테마가 있어 덧씌우면 글자색이 배경과 어긋납니다.
    if 'name="generator" content="archify' in page[:4000]:
        return Response(page, media_type='text/html; charset=utf-8', headers={'Cache-Control': 'no-cache'})
    page = page[:index] + PORTFOLIO_THEME_LINK + '\n' + page[index:] if index >= 0 else PORTFOLIO_THEME_LINK + page
    return Response(page, media_type='text/html; charset=utf-8', headers={'Cache-Control': 'no-cache'})


SITE_URL = oauth.ISSUER
# 로그인 없이 볼 수 있는 화면만 사이트맵에 넣습니다(관리자 전용 /activity는 제외).
SITEMAP_PATHS = [
    '/', '/about', '/projects', '/projects/dubcal', '/projects/album', '/projects/sudoku', '/projects/isegyeidol-rag',
    '/homebrew', '/homebrew/loadtest', '/homebrew/easypad', '/homebrew/sssh', '/homebrew/myip',
    '/portfolio', '/ops', '/status', '/todoist', '/weather', '/sky', '/news', '/github', '/dashboard',
]


@app.get('/robots.txt')
def robots_txt():
    lines = [
        'User-agent: *', 'Allow: /',
        'Disallow: /api/', 'Disallow: /mcp', 'Disallow: /oauth/', 'Disallow: /.well-known/',
        'Disallow: /activity', 'Disallow: /portfolio-files/pages/',
        '', f'Sitemap: {SITE_URL}/sitemap.xml', '',
    ]
    return Response('\n'.join(lines), media_type='text/plain; charset=utf-8', headers={'Cache-Control': 'public, max-age=3600'})


@app.get('/sitemap.xml')
def sitemap_xml():
    paths = list(SITEMAP_PATHS)
    try:
        paths += [f"/portfolio?p={item['id']}" for item in read_portfolio_catalog()]
    except (OSError, ValueError):
        pass
    body = ''.join(f'<url><loc>{html.escape(SITE_URL + path)}</loc></url>' for path in paths)
    xml = f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{body}</urlset>\n'
    return Response(xml, media_type='application/xml; charset=utf-8', headers={'Cache-Control': 'public, max-age=3600'})


@app.get('/api/market')
def market_indicators():
    return JSONResponse(market.snapshot(), headers={'Cache-Control': 'no-cache'})


@app.get('/api/weather')
def weather_forecast():
    return JSONResponse(weather.snapshot(), headers={'Cache-Control': 'no-cache'})


@app.get('/api/history')
def metric_history(range: str = '24h'):
    if range not in history.RANGES:
        return JSONResponse({'detail': '지원하지 않는 기간입니다.'}, status_code=400, headers=no_store)
    result = history.query(range)
    if result is None:
        return JSONResponse({'available': False}, headers=no_store)
    return JSONResponse({'available': True, **result}, headers={'Cache-Control': 'public, max-age=30'})


@app.get('/api/activity')
def activity_feed(request: Request):
    if admin_session_remaining(request) <= 0:
        return JSONResponse({'detail': '관리자 인증이 필요합니다.'}, status_code=401, headers=no_store)
    items = activity.query()
    if items is None:
        return JSONResponse({'available': False, 'items': []}, headers=no_store)
    return JSONResponse({'available': True, 'items': items}, headers=no_store)


# 미디어 다운로드: 작업은 별도 컨테이너(downloader)가 하고, 여기서는 방문자별 요청 제한을 건 뒤 전달합니다.
DOWNLOADER_URL = os.environ.get('DASHBOARD_DOWNLOADER_URL', 'http://127.0.0.1:3010').rstrip('/')
DOWNLOAD_PASS_HEADERS = ('content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition')


# 공개 기능이므로 방문자(IP)별로 요청 횟수를 제한합니다. 프록시가 붙인 X-Forwarded-For의 마지막 값(프록시가 본 접속자)을 씁니다.
# 조회·저장은 분당 1회, 시간당 2회입니다. 미리보기는 조회한 항목의 이미지를 불러오는 요청이라 따로 넉넉하게 둡니다.
DOWNLOAD_LIMITS = {'resolve': [(1, 60), (2, 3600)], 'download': [(1, 60), (2, 3600)], 'preview': [(120, 60)]}
# 제한하지 않는 주소: 서버 자신·내부망·Tailscale(프록시를 거치지 않는 접속)과 서버의 공인 IP(집 안에서 도메인으로 접속),
# 그리고 DASHBOARD_DOWNLOAD_EXEMPT_IPS(쉼표로 구분한 주소 목록)에 적은 주소입니다.
EXEMPT_NETWORKS = [ipaddress.ip_network(n) for n in ('127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '::1/128')]
EXEMPT_ADDRESSES = {a.strip() for a in os.environ.get('DASHBOARD_DOWNLOAD_EXEMPT_IPS', '').split(',') if a.strip()}
download_hits: dict[tuple[str, str], list[float]] = {}
download_hits_lock = Lock()


def client_address(request):
    forwarded = request.headers.get('x-forwarded-for', '').split(',')[-1].strip()
    return forwarded or (request.client.host if request.client else 'unknown')


def download_exempt(address):
    if address in EXEMPT_ADDRESSES or (PUBLIC_IP_HOST and address == own_public_ip()):
        return True
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    return any(ip in network for network in EXEMPT_NETWORKS)


def own_public_ip():
    # 이름 조회가 막혀도 요청이 지연되지 않도록 결과를 60초 캐시하고 짧게 끝냅니다.
    now = time.monotonic()
    cached = own_ip_cache
    if now - cached['at'] > 60:
        cached['at'] = now
        try:
            cached['ip'] = status_pool.submit(resolve_public_ip).result(timeout=1)
        except Exception:
            pass
    return cached['ip']


own_ip_cache = {'at': -1e9, 'ip': None}


def downloader_denied(request, kind):
    address = client_address(request)
    if download_exempt(address):
        return None
    rules = DOWNLOAD_LIMITS[kind]
    horizon = max(window for _, window in rules)
    now = time.monotonic()
    key = (address, kind)
    with download_hits_lock:
        if len(download_hits) > 5000:
            for stale in [k for k, v in download_hits.items() if not v or now - v[-1] > 3600]:
                del download_hits[stale]
        hits = [t for t in download_hits.get(key, []) if now - t < horizon]
        for limit, window in rules:
            recent = [t for t in hits if now - t < window]
            if len(recent) >= limit:
                download_hits[key] = hits
                wait = int(window - (now - recent[0])) + 1
                scope = '분당' if window == 60 else '시간당'
                return JSONResponse({'detail': f'이용 한도({scope} {limit}회)를 넘었습니다. {wait // 60 + 1 if wait > 60 else wait}{"분" if wait > 60 else "초"} 뒤 다시 시도하세요.'},
                                    status_code=429, headers={**no_store, 'Retry-After': str(wait)})
        hits.append(now)
        download_hits[key] = hits
    return None


def downloader_stream(path, request, params=None):
    headers = {'Range': request.headers['range']} if 'range' in request.headers else {}
    client = httpx.Client(timeout=httpx.Timeout(900, connect=5))
    try:
        upstream = client.send(client.build_request('GET', f'{DOWNLOADER_URL}{path}', params=params, headers=headers), stream=True)
    except httpx.HTTPError:
        client.close()
        return JSONResponse({'detail': '다운로드 서버에 연결하지 못했습니다.'}, status_code=503, headers=no_store)
    if upstream.status_code >= 400:
        try:
            detail = json.loads(upstream.read()).get('detail')
        except ValueError:
            detail = None
        upstream.close()
        client.close()
        return JSONResponse({'detail': detail if isinstance(detail, str) else '요청에 실패했습니다.'},
                            status_code=upstream.status_code, headers=no_store)
    passed = {k: v for k, v in upstream.headers.items() if k.lower() in DOWNLOAD_PASS_HEADERS}
    return StreamingResponse(upstream.iter_raw(), status_code=upstream.status_code, headers={**passed, 'Cache-Control': 'private, no-store'},
                             background=BackgroundTask(lambda: (upstream.close(), client.close())))


class DownloadResolve(BaseModel):
    url: str = Field(min_length=8, max_length=500)


@app.post('/api/dl/resolve')
def download_resolve(payload: DownloadResolve, request: Request):
    if denied := downloader_denied(request, 'resolve'):
        return denied
    try:
        response = httpx.post(f'{DOWNLOADER_URL}/resolve', json={'url': payload.url}, timeout=httpx.Timeout(150, connect=5))
    except httpx.HTTPError:
        return JSONResponse({'detail': '다운로드 서버에 연결하지 못했습니다.'}, status_code=503, headers=no_store)
    try:
        body = response.json()
    except ValueError:
        body = {}
    if response.status_code >= 400:
        detail = body.get('detail') if isinstance(body, dict) else None
        return JSONResponse({'detail': detail if isinstance(detail, str) else '조회에 실패했습니다.'},
                            status_code=response.status_code, headers=no_store)
    return JSONResponse(body, headers=no_store)


@app.get('/api/dl/preview/{job}/{number}')
def download_preview(job: str, number: int, request: Request):
    if denied := downloader_denied(request, 'preview'):
        return denied
    return downloader_stream(f'/preview/{quote(job, safe="")}/{number}', request)


@app.get('/api/dl/download')
def download_files(job: str, items: str, request: Request):
    if denied := downloader_denied(request, 'download'):
        return denied
    return downloader_stream('/download', request, {'job': job, 'items': items})


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=10, max_length=256)
    auth: str = Field(min_length=10, max_length=128)


class PushSubscription(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2048)
    keys: PushKeys


class PushEndpoint(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2048)


class PushSettings(BaseModel):
    forecastEnabled: bool = True
    fxEnabled: bool = True
    fxThreshold: float = Field(default=0.5, gt=0, le=20)


def push_admin(request, action):
    """관리자 인증을 확인하고 DB 연결을 열어 action(connection)을 실행합니다."""
    if admin_session_remaining(request) <= 0:
        return JSONResponse({'detail': '관리자 인증이 필요합니다.'}, status_code=401, headers=no_store)
    try:
        with contextlib.closing(push.connect()) as connection:
            return JSONResponse(action(connection), headers=no_store)
    except push.psycopg.Error:
        return JSONResponse({'detail': '데이터베이스에 연결하지 못했습니다.'}, status_code=503, headers=no_store)


@app.post('/internal/push/{job}')
def push_job(job: str, request: Request):
    """스케줄러(xyOps) 전용. 프록시를 거친 요청은 거부하고, 토큰이 맞을 때만 한 번 실행합니다."""
    if any(request.headers.get(name) for name in ('x-forwarded-for', 'x-real-ip', 'forwarded', 'cf-connecting-ip')):
        return JSONResponse({'detail': '허용되지 않은 경로입니다.'}, status_code=403, headers=no_store)
    scheme, _, candidate = request.headers.get('authorization', '').partition(' ')
    try:
        with contextlib.closing(push.connect()) as connection:
            if scheme.lower() != 'bearer' or not candidate or not push.token_valid(connection, candidate.strip()):
                return JSONResponse({'detail': '인증이 필요합니다.'}, status_code=401, headers=no_store)
            if job not in push.JOBS:
                return JSONResponse({'detail': '알 수 없는 작업입니다.'}, status_code=404, headers=no_store)
            try:
                return JSONResponse({'job': job, 'result': push.run_job(connection, job, market.snapshot, weather.snapshot)}, headers=no_store)
            except LookupError as error:
                return JSONResponse({'job': job, 'detail': str(error)}, status_code=503, headers=no_store)
    except push.psycopg.Error:
        return JSONResponse({'detail': '데이터베이스에 연결하지 못했습니다.'}, status_code=503, headers=no_store)


@app.get('/api/push/config')
def push_config(request: Request, endpoint: str | None = None):
    return push_admin(request, lambda connection: {
        **push.public_info(connection), 'thisDevice': bool(endpoint) and push.subscribed(connection, endpoint)})


@app.post('/api/push/subscribe')
def push_subscribe(body: PushSubscription, request: Request):
    if not push.endpoint_allowed(body.endpoint):
        return JSONResponse({'detail': '지원하지 않는 푸시 서비스 주소입니다.'}, status_code=400, headers=no_store)
    return push_admin(request, lambda connection: push.add_subscription(connection, body.endpoint, body.keys.p256dh, body.keys.auth) or {'ok': True})


@app.post('/api/push/unsubscribe')
def push_unsubscribe(body: PushEndpoint, request: Request):
    return push_admin(request, lambda connection: push.remove_subscription(connection, body.endpoint) or {'ok': True})


@app.put('/api/push/settings')
def push_save_settings(body: PushSettings, request: Request):
    settings = body.model_dump()
    return push_admin(request, lambda connection: push.save_settings(connection, settings) or {'settings': settings})


@app.post('/api/push/test')
def push_test(request: Request):
    return push_admin(request, lambda connection: {
        'sent': push.send_all(connection, '테스트 알림', 'dmnkx.com 푸시 알림이 정상적으로 도착했습니다.', '/notifications')})


@app.get('/api/sky')
def sky_snapshot():
    return JSONResponse(sky.snapshot(), headers={'Cache-Control': 'no-cache'})


@app.get('/api/tech')
def tech_news(source: str = 'hn'):
    if source not in techfeeds.SOURCES:
        return JSONResponse({'detail': '지원하지 않는 소식입니다.'}, status_code=400, headers=no_store)
    return JSONResponse(techfeeds.snapshot(source), headers={'Cache-Control': 'no-cache'})


@app.get('/api/portfolio')
def portfolio():
    try:
        items = read_portfolio_catalog()
    except (OSError, ValueError):
        return JSONResponse({'detail': '포트폴리오 목록을 읽지 못했습니다.'}, status_code=503, headers=no_store)
    return JSONResponse({'items': items}, headers={'Cache-Control': 'no-cache'})


@app.get('/api/todoist/tasks')
def todoist_tasks(request: Request):
    admin = admin_session_remaining(request) > 0
    base = {'admin': admin, 'allPublic': TODOIST_FILTER == TODOIST_PUBLIC_FILTER}
    if todoist_token is None:
        return JSONResponse({**base, 'configured': False, 'tasks': []}, headers=no_store)
    try:
        tasks, sections, completed = read_todoist_tasks(admin)
        return JSONResponse({**base, 'configured': True, 'tasks': tasks, 'sections': sections, 'completed': completed},
                            headers=no_store)
    except TodoistError as error:
        return JSONResponse({'detail': error.detail}, status_code=error.status_code, headers=no_store)


def change_todoist_task(request, task_id, action):
    if admin_session_remaining(request) <= 0:
        return JSONResponse({'detail': '관리자 인증이 필요합니다.'}, status_code=401, headers=no_store)
    if todoist_token is None:
        return JSONResponse({'detail': 'Todoist 토큰이 설정되지 않았습니다.'}, status_code=503, headers=no_store)
    if not TODOIST_TASK_ID.match(task_id):
        return JSONResponse({'detail': '잘못된 할 일 id입니다.'}, status_code=400, headers=no_store)
    try:
        todoist_request(f'/tasks/{quote(task_id, safe="")}/{action}', method='POST')
    except TodoistError as error:
        return JSONResponse({'detail': error.detail}, status_code=error.status_code, headers=no_store)
    finally:
        clear_todoist_tasks()
    return JSONResponse(None, headers=no_store)


@app.post('/api/todoist/tasks/{task_id}/close')
def close_todoist_task(task_id: str, request: Request):
    return change_todoist_task(request, task_id, 'close')


class TodoistMove(BaseModel):
    # sectionId가 없으면 섹션 밖(projectId 프로젝트 바로 아래)으로 옮깁니다.
    sectionId: str | None = Field(default=None, max_length=64)
    projectId: str = Field(min_length=1, max_length=64)


@app.post('/api/todoist/tasks/{task_id}/move')
def move_todoist_task(task_id: str, body: TodoistMove, request: Request):
    if admin_session_remaining(request) <= 0:
        return JSONResponse({'detail': '관리자 인증이 필요합니다.'}, status_code=401, headers=no_store)
    if todoist_token is None:
        return JSONResponse({'detail': 'Todoist 토큰이 설정되지 않았습니다.'}, status_code=503, headers=no_store)
    if not TODOIST_TASK_ID.match(task_id):
        return JSONResponse({'detail': '잘못된 할 일 id입니다.'}, status_code=400, headers=no_store)
    try:
        # 칸반에 보이는 섹션·프로젝트로만 옮기게 합니다.
        if body.sectionId is not None:
            section = next((section for section in todoist_sections() if section['id'] == body.sectionId), None)
            if section is None or section.get('project_id') != body.projectId:
                return JSONResponse({'detail': '알 수 없는 섹션입니다.'}, status_code=400, headers=no_store)
            target = {'section_id': body.sectionId}
        else:
            if body.projectId not in todoist_projects():
                return JSONResponse({'detail': '알 수 없는 프로젝트입니다.'}, status_code=400, headers=no_store)
            target = {'project_id': body.projectId}
        todoist_request(f'/tasks/{quote(task_id, safe="")}/move', method='POST', body=target)
    except TodoistError as error:
        return JSONResponse({'detail': error.detail}, status_code=error.status_code, headers=no_store)
    finally:
        clear_todoist_tasks()
    return JSONResponse(None, headers=no_store)


@app.post('/api/todoist/tasks/{task_id}/reopen')
def reopen_todoist_task(task_id: str, request: Request):
    return change_todoist_task(request, task_id, 'reopen')


if PORTFOLIO.is_dir():
    app.mount('/portfolio-files', StaticFiles(directory=PORTFOLIO), name='portfolio-files')

if DIST.is_dir():
    app.mount('/assets', StaticFiles(directory=DIST / 'assets'), name='assets')
    if (DIST / 'icons').is_dir():
        app.mount('/icons', StaticFiles(directory=DIST / 'icons'), name='icons')

    # PWA: 매니페스트와 서비스 워커는 배포 즉시 반영되도록 매번 확인(no-cache)하게 합니다.
    @app.get('/manifest.webmanifest')
    def manifest():
        return FileResponse(DIST / 'manifest.webmanifest', media_type='application/manifest+json',
                            headers={'Cache-Control': 'no-cache'})

    @app.get('/favicon.svg')
    def favicon():
        return FileResponse(DIST / 'favicon.svg', media_type='image/svg+xml',
                            headers={'Cache-Control': 'public, max-age=86400'})

    @app.get('/sw.js')
    def service_worker():
        return FileResponse(DIST / 'sw.js', media_type='text/javascript',
                            headers={'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/'})

    @app.get('/')
    @app.get('/status')
    @app.get('/github')
    @app.get('/todoist')
    @app.get('/news')
    @app.get('/loadtest')
    @app.get('/homebrew')
    @app.get('/homebrew/{tool}')
    @app.get('/projects')
    @app.get('/projects/{project}')
    @app.get('/portfolio')
    @app.get('/ops')
    @app.get('/about')
    @app.get('/sky')
    @app.get('/download')
    @app.get('/activity')
    @app.get('/notifications')
    @app.get('/weather')
    @app.get('/dashboard')
    def index():
        return FileResponse(DIST / 'index.html', headers={'Cache-Control': 'no-cache'})


def listen(address, port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        for attempt in range(60):
            try:
                listener.bind((address, port))
                break
            except OSError as error:
                if error.errno != errno.EADDRNOTAVAIL or attempt == 59:
                    raise
                time.sleep(2)
        listener.listen()
        server = uvicorn.Server(uvicorn.Config(app, access_log=False))
        server.run(sockets=[listener])


if __name__ == '__main__':
    activity.start()
    history.start(read_metrics, lambda: {name: accepts_connections(address) for name, address in SERVICES.items()})
    listen(os.environ.get('DASHBOARD_BIND', '127.0.0.1'), int(os.environ.get('DASHBOARD_PORT', '3000')))
