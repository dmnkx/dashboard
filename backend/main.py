import errno
import os
import shutil
import socket
import time
from pathlib import Path
from threading import Lock

import uvicorn
from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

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


def read_server_status():
    public_ip = None
    if PUBLIC_IP_HOST:
        try:
            public_ip = socket.gethostbyname(PUBLIC_IP_HOST)
        except OSError:
            pass
    return {
        'publicIp': public_ip,
        'uptime': int(float((PROC / 'uptime').read_text().split()[0])),
        'services': {name: accepts_connections(address) for name, address in SERVICES.items()},
    }


@app.get('/api/metrics')
def metrics():
    return JSONResponse(read_metrics(), headers={'Cache-Control': 'no-store'})


@app.get('/api/services')
def services():
    return JSONResponse(read_server_status(), headers={'Cache-Control': 'no-store'})


@app.get('/api/status')
def status():
    return JSONResponse({**read_metrics(), **read_server_status()}, headers={'Cache-Control': 'no-store'})


@app.get('/api/config')
def config():
    return JSONResponse({
        'serviceHost': SERVICE_HOST or None,
        'adminUrls': {
            'proxy': os.environ.get('DASHBOARD_PROXY_URL') or None,
            'portainer': os.environ.get('DASHBOARD_PORTAINER_URL') or None,
        },
    }, headers={'Cache-Control': 'no-store'})


if DIST.is_dir():
    app.mount('/assets', StaticFiles(directory=DIST / 'assets'), name='assets')

    @app.get('/')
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
