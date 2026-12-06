"""하늘 화면 데이터: 서울 상공 항공기(OpenSky), 동아시아 지진(USGS), ISS 위치(wheretheiss.at), 지자기 지수(NOAA SWPC).

모두 키가 필요 없는 공개 출처이고, 방문자 요청 시점에 만료된 항목만 한 번 새로 가져옵니다(출처별 보관 시간이 다름).
실패하면 마지막 값을 유지하고 'stale'을 표시합니다. OpenSky는 익명 하루 400크레딧이라 호출 수를 세어 한도 안에서만 부릅니다.
"""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import httpx

TIMEOUT = 5.0
HEADERS = {'User-Agent': 'dashboard-sky', 'Accept': 'application/json'}
SEOUL_BOX = {'lamin': 37.2, 'lamax': 37.9, 'lomin': 126.5, 'lomax': 127.4}  # 25제곱도 이하라 1크레딧
OPENSKY_DAILY_LIMIT = 300
RETRY_SECONDS = 30


def fetch_aircraft(client):
    response = client.get('https://opensky-network.org/api/states/all', params=SEOUL_BOX)
    response.raise_for_status()
    flights = []
    for state in response.json().get('states') or []:
        lon, lat = state[5], state[6]
        if lon is None or lat is None:
            continue
        altitude = state[7] if state[7] is not None else state[13]
        flights.append({
            'callsign': (state[1] or '').strip() or state[0], 'country': state[2], 'lon': lon, 'lat': lat,
            'altitude': altitude, 'onGround': bool(state[8]),
            'speed': round(state[9] * 3.6) if state[9] is not None else None,
            'track': state[10], 'climb': state[11]})
    flights.sort(key=lambda flight: (flight['onGround'], -(flight['altitude'] or 0)))
    return flights[:40]


def fetch_quakes(client):
    start = (datetime.now(timezone.utc) - timedelta(days=30)).strftime('%Y-%m-%d')
    response = client.get('https://earthquake.usgs.gov/fdsnws/event/1/query', params={
        'format': 'geojson', 'minlatitude': 30, 'maxlatitude': 45, 'minlongitude': 120, 'maxlongitude': 146,
        'minmagnitude': 3, 'orderby': 'time', 'limit': 10, 'starttime': start})
    response.raise_for_status()
    quakes = []
    for feature in response.json().get('features', []):
        props, coords = feature['properties'], feature['geometry']['coordinates']
        quakes.append({'mag': props.get('mag'), 'place': props.get('place'), 'time': (props.get('time') or 0) // 1000,
                       'depth': coords[2] if len(coords) > 2 else None, 'url': props.get('url')})
    return quakes


def fetch_iss(client):
    response = client.get('https://api.wheretheiss.at/v1/satellites/25544')
    response.raise_for_status()
    body = response.json()
    return {'lat': body['latitude'], 'lon': body['longitude'], 'altitude': round(body['altitude']),
            'speed': round(body['velocity']), 'visibility': body.get('visibility'), 'time': body.get('timestamp')}


def fetch_kp(client):
    response = client.get('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json')
    response.raise_for_status()
    rows = response.json()[-8:]  # 3시간 단위 8개 = 최근 24시간
    return {'latest': rows[-1]['Kp'], 'time': rows[-1]['time_tag'], 'series': [row['Kp'] for row in rows]}


class Source:
    def __init__(self, name, ttl, fetch):
        self.name, self.ttl, self.fetch = name, ttl, fetch
        self.data, self.fetched, self.attempted, self.stale = None, 0.0, 0.0, False


SOURCES = [Source('aircraft', 60, fetch_aircraft), Source('quakes', 300, fetch_quakes),
           Source('iss', 5, fetch_iss), Source('kp', 600, fetch_kp)]
lock = threading.Lock()
opensky_calls = []  # 최근 24시간 호출 시각


def due(source, now):
    if now - source.fetched < source.ttl or now - source.attempted < min(RETRY_SECONDS, source.ttl):
        return False
    if source.name == 'aircraft':
        opensky_calls[:] = [t for t in opensky_calls if now - t < 86400]
        if len(opensky_calls) >= OPENSKY_DAILY_LIMIT:
            source.stale = source.data is not None
            return False
    return True


def refresh(source, client):
    source.attempted = time.time()
    if source.name == 'aircraft':
        opensky_calls.append(source.attempted)
    try:
        source.data, source.fetched, source.stale = source.fetch(client), time.time(), False
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
        source.stale = source.data is not None


def snapshot():
    with lock:
        now = time.time()
        pending = [source for source in SOURCES if due(source, now)]
        if pending:
            with httpx.Client(timeout=TIMEOUT, headers=HEADERS, follow_redirects=True) as client, \
                    ThreadPoolExecutor(max_workers=len(pending)) as pool:
                list(pool.map(lambda source: refresh(source, client), pending))
        return {source.name: {'data': source.data, 'stale': source.stale, 'updatedAt': source.fetched or None}
                for source in SOURCES}


def warm():
    threading.Thread(target=snapshot, daemon=True).start()
