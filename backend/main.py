import base64
import binascii
import errno
import hmac
import os
import secrets
import shutil
import socket
import time
from pathlib import Path
from threading import Lock

import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

PROC = Path(os.environ.get('DASHBOARD_PROC', '/proc'))
DISK = Path(os.environ.get('DASHBOARD_DISK', Path.cwd()))
DIST = Path(__file__).with_name('dist')
SERVICE_HOST = os.environ.get('DASHBOARD_SERVICE_HOST')
PUBLIC_IP_HOST = os.environ.get('DASHBOARD_PUBLIC_IP_HOST')
SERVICES = {
    'postgresql': (os.environ.get('DASHBOARD_POSTGRES_HOST', '127.0.0.1'), 5432),
    'proxy': (os.environ.get('DASHBOARD_PROXY_HOST', '127.0.0.1'), 81),
    'portainer': (os.environ.get('DASHBOARD_PORTAINER_HOST', '127.0.0.1'), 9443),
}

app = FastAPI(title='MINIPC Dashboard', docs_url=None, redoc_url=None, openapi_url=None)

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
        encoded = OTP_FILE.read_text().strip().upper()
        decoded = base64.b32decode(encoded + '=' * (-len(encoded) % 8))
        return decoded if len(decoded) >= 16 else None
    except (OSError, ValueError, binascii.Error):
        return None


otp_secret = load_otp_secret()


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


def read_server_status(include_public_ip):
    result = {
        'uptime': int(float((PROC / 'uptime').read_text().split()[0])),
        'services': {name: accepts_connections(address) for name, address in SERVICES.items()},
    }
    if include_public_ip:
        try:
            result['publicIp'] = socket.gethostbyname(PUBLIC_IP_HOST) if PUBLIC_IP_HOST else None
        except OSError:
            result['publicIp'] = None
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


@app.post('/api/admin/session')
def login(body: OtpLogin, request: Request):
    global last_accepted_step
    if otp_secret is None:
        return JSONResponse({'detail': '관리자 OTP가 설정되지 않았습니다.'}, status_code=503, headers=no_store)

    with admin_lock:
        now = time.monotonic()
        otp_attempts[:] = [attempt for attempt in otp_attempts if now - attempt < ATTEMPT_WINDOW]
        if len(otp_attempts) >= ATTEMPT_LIMIT:
            return JSONResponse({'detail': '잠시 후 다시 시도하세요.'}, status_code=429, headers=no_store)

        step = int(time.time()) // 30
        accepted_step = next((
            candidate for candidate in (step, step - 1, step + 1)
            if candidate > last_accepted_step and hmac.compare_digest(body.code, totp_code(otp_secret, candidate))
        ), None)
        if accepted_step is None:
            otp_attempts.append(now)
            return JSONResponse({'detail': '유효한 새 OTP 코드를 입력하세요.'}, status_code=401, headers=no_store)

        last_accepted_step = accepted_step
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


if DIST.is_dir():
    app.mount('/assets', StaticFiles(directory=DIST / 'assets'), name='assets')

    @app.get('/')
    @app.get('/status')
    @app.get('/github')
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
    listen(os.environ.get('DASHBOARD_BIND', '127.0.0.1'), int(os.environ.get('DASHBOARD_PORT', '3000')))
