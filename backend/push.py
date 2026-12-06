"""브라우저 푸시(Web Push) 알림.

- 구독 정보와 설정, VAPID 키는 PostgreSQL에 저장합니다. 첫 실행에 VAPID 키 한 쌍을 만들어 보관합니다.
- 구독과 설정 변경은 main.py가 관리자(OTP) 인증을 확인한 뒤에만 호출합니다.
- 발송 시각은 스케줄러(xyOps)가 정합니다. 스케줄러가 내부 엔드포인트를 호출하면 run_job이 일기예보·환율을 한 번 평가해 보냅니다.
- 같은 날 일기예보와 같은 고시값의 환율은 다시 보내지 않아, 스케줄러가 재시도해도 알림이 중복되지 않습니다.
- 푸시 서비스가 만료(404/410)로 응답한 구독은 자동으로 지웁니다.
"""

import base64
import json
import hmac
import secrets
import threading
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import psycopg
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

import history

SEND_TIMEOUT = 10
SUBJECT = 'https://dmnkx.com'
ALLOWED_HOST_SUFFIXES = ('.googleapis.com', '.mozilla.com', '.push.apple.com', '.notify.windows.com')
KST = timezone(timedelta(hours=9))

SCHEMA = '''
CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint   text        PRIMARY KEY,
    p256dh     text        NOT NULL,
    auth       text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS push_config (
    key   text  PRIMARY KEY,
    value jsonb NOT NULL
);
'''

DEFAULT_SETTINGS = {'forecastEnabled': True, 'fxEnabled': True, 'fxThreshold': 0.5}
lock = threading.Lock()


def endpoint_allowed(endpoint):
    parsed = urlparse(endpoint)
    host = parsed.hostname or ''
    return parsed.scheme == 'https' and any(host.endswith(suffix) for suffix in ALLOWED_HOST_SUFFIXES)


def connect():
    connection = history.connect()
    with connection.cursor() as cursor:
        cursor.execute(SCHEMA)
    return connection


def read_config(connection, key, default=None):
    with connection.cursor() as cursor:
        cursor.execute('SELECT value FROM push_config WHERE key = %s', (key,))
        row = cursor.fetchone()
    return row[0] if row else default


def write_config(connection, key, value):
    with connection.cursor() as cursor:
        cursor.execute('INSERT INTO push_config (key, value) VALUES (%s, %s) '
                       'ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', (key, json.dumps(value)))


def vapid_keys(connection):
    """VAPID 키 한 쌍을 돌려줍니다. 없으면 만들어 저장합니다."""
    stored = read_config(connection, 'vapid')
    if stored:
        return stored
    with lock:
        stored = read_config(connection, 'vapid')
        if stored:
            return stored
        vapid = Vapid()
        vapid.generate_keys()
        private = vapid.private_pem().decode()
        public = vapid.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        stored = {'private': private, 'public': base64.urlsafe_b64encode(public).rstrip(b'=').decode()}
        write_config(connection, 'vapid', stored)
        return stored


def get_settings(connection):
    return {**DEFAULT_SETTINGS, **(read_config(connection, 'settings', {}) or {})}


def save_settings(connection, settings):
    write_config(connection, 'settings', settings)


def public_info(connection):
    with connection.cursor() as cursor:
        cursor.execute('SELECT count(*) FROM push_subscriptions')
        devices = cursor.fetchone()[0]
    return {'publicKey': vapid_keys(connection)['public'], 'settings': get_settings(connection), 'devices': devices}


def subscribed(connection, endpoint):
    with connection.cursor() as cursor:
        cursor.execute('SELECT 1 FROM push_subscriptions WHERE endpoint = %s', (endpoint,))
        return cursor.fetchone() is not None


def add_subscription(connection, endpoint, p256dh, auth):
    with connection.cursor() as cursor:
        cursor.execute('INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES (%s, %s, %s) '
                       'ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth', (endpoint, p256dh, auth))


def remove_subscription(connection, endpoint):
    with connection.cursor() as cursor:
        cursor.execute('DELETE FROM push_subscriptions WHERE endpoint = %s', (endpoint,))


def send_all(connection, title, body, url='/'):
    """모든 구독 기기에 보냅니다. 성공한 건수를 돌려줍니다."""
    private = Vapid.from_pem(vapid_keys(connection)['private'].encode())
    with connection.cursor() as cursor:
        cursor.execute('SELECT endpoint, p256dh, auth FROM push_subscriptions')
        targets = cursor.fetchall()
    sent = 0
    for endpoint, p256dh, auth in targets:
        try:
            webpush({'endpoint': endpoint, 'keys': {'p256dh': p256dh, 'auth': auth}},
                    data=json.dumps({'title': title, 'body': body, 'url': url}, ensure_ascii=False),
                    vapid_private_key=private, vapid_claims={'sub': SUBJECT}, timeout=SEND_TIMEOUT, ttl=3600)
            sent += 1
        except WebPushException as error:
            status = getattr(error.response, 'status_code', None)
            if status in (404, 410):
                remove_subscription(connection, endpoint)
        except Exception:  # 한 기기의 실패가 다른 기기 발송을 막지 않게 합니다.
            continue
    return sent


def check_fx(connection, settings, state, rate):
    """새 고시값이면 한 번 평가해, 직전 고시값 대비 변동률이 기준 이상일 때만 알립니다. 결과 문구를 돌려줍니다."""
    if not settings.get('fxEnabled'):
        return '환율 알림이 꺼져 있습니다.'
    if not rate or rate.get('changePercent') is None or rate.get('stale'):
        raise LookupError('환율 값을 가져오지 못했거나 오래되었습니다.')
    if state.get('fxAsOf') == rate.get('asOf'):
        return f"{rate.get('asOf')} 고시값은 이미 확인했습니다."
    state['fxAsOf'] = rate.get('asOf')
    percent = rate['changePercent']
    if abs(percent) < settings.get('fxThreshold', 0.5):
        return f'변동률 {percent:+.2f}%로 기준 미만이라 보내지 않았습니다.'
    arrow, word = ('▲', '올랐') if percent > 0 else ('▼', '내렸')
    sent = send_all(connection, f'USD/KRW {arrow} {abs(percent):.2f}%',
                    f"{rate['value']:,.2f}원으로 전 고시 대비 {abs(rate['change']):,.2f}원({abs(percent):.2f}%) {word}습니다. ({rate.get('asOf')} 기준)", '/dashboard')
    return f'변동률 {percent:+.2f}% 알림을 {sent}대에 보냈습니다.'


def describe(code):
    """날씨 코드를 짧은 한글로 바꿉니다(화면의 describeWeather와 같은 기준)."""
    if code is None:
        return '정보 없음'
    for limit, label in ((0, '맑음'), (2, '구름 조금'), (3, '흐림'), (48, '안개'), (57, '이슬비'), (67, '비'), (77, '눈'), (82, '소나기'), (86, '눈 소나기')):
        if code <= limit:
            return label
    return '뇌우'


def check_forecast(connection, settings, state, weather, now):
    """서울의 오늘 일기예보(오전·오후 날씨, 기온, 강수확률)를 하루 한 번 보냅니다. 결과 문구를 돌려줍니다."""
    today = now.strftime('%Y-%m-%d')
    if not settings.get('forecastEnabled'):
        return '일기예보 알림이 꺼져 있습니다.'
    if state.get('forecastDate') == today:
        return '오늘 일기예보는 이미 보냈습니다.'
    days = weather.get('days') or []
    if not weather.get('available') or not days or days[0].get('date') != today:
        raise LookupError('오늘 날씨 데이터를 가져오지 못했습니다.')
    lines = []
    for name, part in (('오전', days[0].get('am')), ('오후', days[0].get('pm'))):
        if part:
            lines.append(f"{name} {describe(part.get('code'))} {round(part['min'])}~{round(part['max'])}° · 강수확률 {part.get('pop') or 0}%")
    if not lines:
        raise LookupError('오늘 예보에 오전·오후 값이 없습니다.')
    sent = send_all(connection, f'오늘 서울 일기예보 ({now.month}/{now.day})', '\n'.join(lines), '/weather')
    state['forecastDate'] = today
    return f'일기예보를 {sent}대에 보냈습니다.'


JOBS = ('forecast', 'fx')


def scheduler_token(connection):
    """스케줄러가 내부 엔드포인트를 호출할 때 쓰는 토큰입니다. 없으면 만들어 저장합니다."""
    stored = (read_config(connection, 'scheduler') or {}).get('token')
    if stored:
        return stored
    with lock:
        stored = (read_config(connection, 'scheduler') or {}).get('token')
        if not stored:
            stored = secrets.token_urlsafe(32)
            write_config(connection, 'scheduler', {'token': stored})
        return stored


def token_valid(connection, candidate):
    return hmac.compare_digest(scheduler_token(connection).encode(), candidate.encode())


def run_job(connection, job, fx_snapshot, weather_snapshot):
    """스케줄러가 호출한 작업을 한 번 실행합니다. 값을 못 가져오면 LookupError를 올려 호출 쪽이 실패로 알게 합니다."""
    settings = get_settings(connection)
    state = read_config(connection, 'state', {}) or {}
    before = json.dumps(state, sort_keys=True)
    try:
        if job == 'forecast':
            result = check_forecast(connection, settings, state, weather_snapshot(), datetime.now(KST))
        else:
            result = check_fx(connection, settings, state, (fx_snapshot() or {}).get('usdkrw'))
    finally:
        if json.dumps(state, sort_keys=True) != before:
            write_config(connection, 'state', state)
    return result
