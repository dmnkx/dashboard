"""시장 지표(원/달러 환율, S&P 500, 나스닥 100, SCHD)를 무료 공개 출처에서 가져와 1시간 보관합니다.

- 환율: Frankfurter(유럽중앙은행 기준환율, 영업일 하루 1회 고시). 키가 필요 없습니다.
- 주가: Twelve Data 무료 요금제. API 키가 없으면 주가 카드는 설정 대기로 표시합니다.
  지수 심볼(SPX, NDX)이 요금제에서 막혀 있으면 대응하는 ETF(SPY, QQQ)로 자동 대체하고 화면에 기준을 밝힙니다.
방문자 수와 상관없이 외부 호출은 1시간에 한 번뿐입니다. 출처가 실패하면 마지막 값을 유지하고 지연 표시를 붙입니다.
증권사 API는 쓰지 않습니다. 공개 재배포 약관 문제가 있기 때문입니다.
"""

import threading
import time
from datetime import date, timedelta
from pathlib import Path

import httpx

SECRETS = Path('/run/dashboard-secrets')
FRANKFURTER = 'https://api.frankfurter.dev/v1'
TWELVE_DATA = 'https://api.twelvedata.com'
REFRESH_SECONDS = 3600
RETRY_SECONDS = 300
POINTS = 30
TIMEOUT = 4.0

# 지수 심볼이 무료 요금제에서 막히면 뒤의 ETF로 대체합니다.
STOCKS = [
    {'id': 'sp500', 'label': 'S&P 500', 'symbols': [('SPX', '지수'), ('SPY', 'ETF(SPY) 기준')]},
    {'id': 'nasdaq100', 'label': '나스닥 100', 'symbols': [('NDX', '지수'), ('QQQ', 'ETF(QQQ) 기준')]},
    {'id': 'schd', 'label': 'SCHD', 'symbols': [('SCHD', 'ETF')]},
]
ORDER = ['usdkrw', 'sp500', 'nasdaq100', 'schd']


def read_secret(name):
    try:
        return (SECRETS / name).read_text().strip() or None
    except OSError:
        return None


API_KEY = read_secret('twelvedata-api-key')
fetch_lock = threading.Lock()
state_lock = threading.Lock()
state = {'items': {}, 'fetched': 0.0, 'attempted': 0.0}


class SourceError(Exception):
    pass


def build_item(item_id, label, unit, points, **extra):
    """points는 (날짜, 값) 목록(오래된 순)입니다."""
    points = points[-POINTS:]
    if len(points) < 2:
        raise SourceError('값이 부족합니다.')
    (as_of, value), (_, previous) = points[-1], points[-2]
    change = value - previous
    return {
        'id': item_id, 'label': label, 'unit': unit, 'status': 'ok', 'stale': False, 'message': None,
        'value': round(value, 4), 'change': round(change, 4),
        'changePercent': round(change / previous * 100, 3) if previous else None,
        'asOf': as_of, 'series': [round(point[1], 4) for point in points], **extra,
    }


def fetch_exchange_rate(client):
    start = (date.today() - timedelta(days=POINTS * 2)).isoformat()
    response = client.get(f'{FRANKFURTER}/{start}..', params={'base': 'USD', 'symbols': 'KRW'})
    response.raise_for_status()
    rates = response.json().get('rates') or {}
    points = [(day, values['KRW']) for day, values in sorted(rates.items()) if 'KRW' in values]
    return build_item('usdkrw', '원/달러 환율', '원', points, basis='유럽중앙은행 기준환율(하루 1회)',
                      source='Frankfurter · 유럽중앙은행')


def fetch_stock(client, entry):
    if not API_KEY:
        return {'id': entry['id'], 'label': entry['label'], 'status': 'unconfigured', 'stale': False,
                'message': '주가 출처(API 키) 설정을 기다리는 중입니다.'}
    last_error = 'unknown'
    for symbol, basis in entry['symbols']:
        response = client.get(f'{TWELVE_DATA}/time_series', params={
            'symbol': symbol, 'interval': '1day', 'outputsize': POINTS, 'apikey': API_KEY})
        body = response.json()
        if response.status_code != 200 or body.get('status') == 'error':
            last_error = str(body.get('message') or response.status_code)[:160]
            continue
        values = body.get('values') or []
        points = [(row['datetime'][:10], float(row['close'])) for row in reversed(values)]
        currency = (body.get('meta') or {}).get('currency') or 'USD'
        unit = 'pt' if basis == '지수' else currency
        return build_item(entry['id'], entry['label'], unit, points, basis=basis, source='Twelve Data (지연 가능)')
    raise SourceError(last_error)


def fetch_all():
    results, errors = {}, {}
    with httpx.Client(timeout=TIMEOUT, follow_redirects=True) as client:
        jobs = [('usdkrw', lambda: fetch_exchange_rate(client))] + [
            (entry['id'], (lambda entry=entry: fetch_stock(client, entry))) for entry in STOCKS]
        for item_id, job in jobs:
            try:
                results[item_id] = job()
            except (httpx.HTTPError, SourceError, ValueError, KeyError) as error:
                errors[item_id] = str(error)[:160] or error.__class__.__name__
    return results, errors


def snapshot():
    """보관된 값이 1시간 넘었으면 한 번만 새로 가져옵니다. 동시에 들어온 요청은 같은 결과를 기다립니다."""
    now = time.time()
    with fetch_lock:
        with state_lock:
            due = now - state['fetched'] >= REFRESH_SECONDS and now - state['attempted'] >= RETRY_SECONDS
            if due:
                state['attempted'] = now
        if due:
            results, errors = fetch_all()
            with state_lock:
                for item_id, item in results.items():
                    state['items'][item_id] = item
                for item_id, message in errors.items():
                    old = state['items'].get(item_id)
                    # 마지막 값을 유지하되 지연 표시와 사유를 붙입니다.
                    state['items'][item_id] = {**old, 'stale': True, 'message': message} if old and old.get('status') == 'ok' else {
                        'id': item_id, 'label': next((s['label'] for s in STOCKS if s['id'] == item_id), '원/달러 환율'),
                        'status': 'error', 'stale': False, 'message': message}
                if all(i.get('status') != 'error' and not i.get('stale') for i in state['items'].values()):
                    state['fetched'] = now
    with state_lock:
        items = [state['items'][item_id] for item_id in ORDER if item_id in state['items']]
        return {'items': items, 'updatedAt': state['fetched'] or None, 'refreshSeconds': REFRESH_SECONDS}


def warm():
    """서버가 켜지면 첫 방문자를 기다리지 않도록 미리 한 번 가져옵니다."""
    threading.Thread(target=snapshot, daemon=True).start()
