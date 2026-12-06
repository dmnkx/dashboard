"""서버 지표와 서비스 연결 점검을 PostgreSQL에 기록하고 이력을 조회합니다.

- 1분마다 CPU·메모리·디스크 사용률과 서비스 연결 여부를 기록합니다.
- 30일이 지난 기록은 1시간마다 지웁니다.
- DB에 접속하지 못해도 대시보드의 다른 기능은 그대로 동작하고, 수집은 다시 접속을 시도합니다.
"""

import os
import threading
import time
from pathlib import Path

import psycopg

SECRETS = Path('/run/dashboard-secrets')
INTERVAL_SECONDS = 60
RETENTION_DAYS = 30
PURGE_SECONDS = 3600
CONNECT_TIMEOUT = 3

# 기간별 묶음 크기: 점 수가 300개 안팎이 되도록 정합니다.
RANGES = {
    '24h': {'hours': 24, 'bucket': '5 minutes'},
    '7d': {'hours': 24 * 7, 'bucket': '30 minutes'},
    '30d': {'hours': 24 * 30, 'bucket': '2 hours'},
}

SCHEMA = '''
CREATE TABLE IF NOT EXISTS metric_samples (
    ts          timestamptz PRIMARY KEY DEFAULT now(),
    cpu         real        NOT NULL,
    memory_used bigint      NOT NULL,
    memory_total bigint     NOT NULL,
    disk_used   bigint      NOT NULL,
    disk_total  bigint      NOT NULL
);
CREATE TABLE IF NOT EXISTS service_checks (
    ts      timestamptz NOT NULL DEFAULT now(),
    service text        NOT NULL,
    ok      boolean     NOT NULL,
    PRIMARY KEY (service, ts)
);
'''


def read_password():
    try:
        return (SECRETS / 'postgres-password').read_text().strip() or None
    except OSError:
        return None


def connect():
    password = read_password()
    if not password:
        raise psycopg.OperationalError('DB 비밀번호가 설정되지 않았습니다.')
    return psycopg.connect(
        host=os.environ.get('DASHBOARD_POSTGRES_HOST', '127.0.0.1'),
        port=int(os.environ.get('DASHBOARD_POSTGRES_PORT', '5432')),
        dbname=os.environ.get('DASHBOARD_POSTGRES_DB', 'dashboard'),
        user=os.environ.get('DASHBOARD_POSTGRES_USER', 'dashboard'),
        password=password, connect_timeout=CONNECT_TIMEOUT, autocommit=True)


def record(connection, metrics, services):
    # 서버를 켠 직후 첫 CPU 값은 아직 계산 전이라 비어 있습니다. 그 분은 건너뜁니다.
    if metrics['cpu'] is None:
        return
    with connection.cursor() as cursor:
        cursor.execute(
            'INSERT INTO metric_samples (cpu, memory_used, memory_total, disk_used, disk_total) '
            'VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING',
            (metrics['cpu'], metrics['memory']['used'], metrics['memory']['total'],
             metrics['disk']['used'], metrics['disk']['total']))
        cursor.executemany(
            'INSERT INTO service_checks (service, ok) VALUES (%s, %s) ON CONFLICT DO NOTHING',
            list(services.items()))


def purge(connection):
    with connection.cursor() as cursor:
        cursor.execute("DELETE FROM metric_samples WHERE ts < now() - make_interval(days => %s)", (RETENTION_DAYS,))
        cursor.execute("DELETE FROM service_checks WHERE ts < now() - make_interval(days => %s)", (RETENTION_DAYS,))


def collect_forever(read_metrics, read_services):
    connection, last_purge = None, 0.0
    while True:
        started = time.monotonic()
        try:
            if connection is None or connection.closed:
                connection = connect()
                with connection.cursor() as cursor:
                    cursor.execute(SCHEMA)
            record(connection, read_metrics(), read_services())
            if started - last_purge >= PURGE_SECONDS:
                purge(connection)
                last_purge = started
        except (psycopg.Error, OSError, KeyError, ValueError):
            if connection is not None:
                try:
                    connection.close()
                except psycopg.Error:
                    pass
            connection = None
        time.sleep(max(1.0, INTERVAL_SECONDS - (time.monotonic() - started)))


def start(read_metrics, read_services):
    threading.Thread(target=collect_forever, args=(read_metrics, read_services), daemon=True).start()


def query(range_key):
    """기간별 추세(묶음 평균)와 서비스별 가동률을 돌려줍니다. DB를 쓸 수 없으면 None."""
    spec = RANGES[range_key]
    try:
        with connect() as connection, connection.cursor() as cursor:
            cursor.execute(
                "SELECT extract(epoch FROM date_bin(%s::interval, ts, TIMESTAMPTZ '2000-01-01'))::bigint AS t, "
                "round(avg(cpu)::numeric, 1), round(avg(memory_used::numeric / memory_total * 100), 1), "
                "round(avg(disk_used::numeric / disk_total * 100), 2) "
                "FROM metric_samples WHERE ts >= now() - make_interval(hours => %s) GROUP BY t ORDER BY t",
                (spec['bucket'], spec['hours']))
            points = [{'t': t, 'cpu': float(c), 'memory': float(m), 'disk': float(d)} for t, c, m, d in cursor.fetchall()]
            cursor.execute(
                "SELECT service, count(*), count(*) FILTER (WHERE ok), "
                "extract(epoch FROM max(ts) FILTER (WHERE NOT ok))::bigint "
                "FROM service_checks WHERE ts >= now() - make_interval(hours => %s) GROUP BY service ORDER BY service",
                (spec['hours'],))
            services = [{'name': name, 'checks': total, 'up': up,
                         'uptime': round(up / total * 100, 2) if total else None, 'lastFailure': failure}
                        for name, total, up, failure in cursor.fetchall()]
            cursor.execute('SELECT extract(epoch FROM min(ts))::bigint, count(*) FROM metric_samples')
            since, samples = cursor.fetchone()
    except psycopg.Error:
        return None
    return {'range': range_key, 'points': points, 'services': services, 'since': since, 'samples': samples,
            'bucketSeconds': {'5 minutes': 300, '30 minutes': 1800, '2 hours': 7200}[spec['bucket']]}
