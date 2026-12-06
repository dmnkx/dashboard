"""원/달러 환율을 Frankfurter(유럽중앙은행 기준환율, 영업일 하루 1회 고시)에서 가져와 1시간 보관합니다.

키가 필요 없고, 방문자 수와 상관없이 외부 호출은 1시간에 한 번뿐입니다.
출처가 실패하면 마지막 값을 유지하고 지연 표시를 붙입니다.
주가는 공개 표시 약관 문제로 다루지 않습니다.
"""

import threading
import time
from datetime import date, timedelta

import httpx

FRANKFURTER = 'https://api.frankfurter.dev/v1'
REFRESH_SECONDS = 3600
RETRY_SECONDS = 300
TIMEOUT = 4.0

fetch_lock = threading.Lock()
state = {'item': None, 'fetched': 0.0, 'attempted': 0.0}


def fetch_exchange_rate():
    start = (date.today() - timedelta(days=10)).isoformat()
    response = httpx.get(f'{FRANKFURTER}/{start}..', params={'base': 'USD', 'symbols': 'KRW'},
                         timeout=TIMEOUT, follow_redirects=True)
    response.raise_for_status()
    rates = response.json().get('rates') or {}
    points = [(day, values['KRW']) for day, values in sorted(rates.items()) if 'KRW' in values]
    if len(points) < 2:
        raise ValueError('값이 부족합니다.')
    (as_of, value), (_, previous) = points[-1], points[-2]
    change = value - previous
    return {'value': round(value, 2), 'change': round(change, 2),
            'changePercent': round(change / previous * 100, 2) if previous else None, 'asOf': as_of}


def snapshot():
    """보관된 값이 1시간 넘었으면 한 번만 새로 가져옵니다. 동시에 들어온 요청은 같은 결과를 기다립니다."""
    now = time.time()
    with fetch_lock:
        if now - state['fetched'] >= REFRESH_SECONDS and now - state['attempted'] >= RETRY_SECONDS:
            state['attempted'] = now
            try:
                state['item'] = {**fetch_exchange_rate(), 'stale': False}
                state['fetched'] = now
            except (httpx.HTTPError, ValueError, KeyError):
                if state['item']:
                    state['item']['stale'] = True
        return {'usdkrw': state['item'], 'updatedAt': state['fetched'] or None}


def warm():
    """서버가 켜지면 첫 방문자를 기다리지 않도록 미리 한 번 가져옵니다."""
    threading.Thread(target=snapshot, daemon=True).start()
