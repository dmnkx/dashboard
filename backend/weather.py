"""서울 날씨를 Open-Meteo(무료, 키 불필요, 비상업, CC BY 4.0)에서 가져와 10분 보관합니다.

현재 날씨와 오늘 포함 7일치를 시간별로 받아 하루를 오전(0~11시)과 오후(12~23시)로 나눠 요약합니다.
출처가 실패하면 마지막 값을 유지하고 지연 표시를 붙입니다. 방문자 수와 상관없이 외부 호출은 10분에 한 번입니다.
"""

import threading
import time
from collections import Counter

import httpx

FORECAST = 'https://api.open-meteo.com/v1/forecast'
AIR_QUALITY = 'https://air-quality-api.open-meteo.com/v1/air-quality'
LOCATION = {'latitude': 37.5665, 'longitude': 126.978, 'timezone': 'Asia/Seoul'}
REFRESH_SECONDS = 600
RETRY_SECONDS = 60
TIMEOUT = 5.0
DAYS = 7

fetch_lock = threading.Lock()
state = {'data': None, 'fetched': 0.0, 'attempted': 0.0, 'stale': False}


def summarize(hours):
    """한 시간대(오전 또는 오후)의 시간별 값을 하나로 요약합니다."""
    temps = [h['temp'] for h in hours if h['temp'] is not None]
    if not temps:
        return None
    codes = [h['code'] for h in hours if h['code'] is not None]
    wet = [code for code in codes if code >= 51]
    # 비·눈이 3시간 이상이면 그중 가장 심한 코드, 아니면 가장 흔한 코드
    code = max(wet) if len(wet) >= 3 else Counter(code for code in codes if code < 51 or not wet).most_common(1)[0][0] if codes else None
    return {
        'min': round(min(temps), 1), 'max': round(max(temps), 1), 'code': code,
        'pop': max((h['pop'] for h in hours if h['pop'] is not None), default=None),
        'precip': round(sum(h['precip'] or 0 for h in hours), 1),
    }


def fetch_weather():
    with httpx.Client(timeout=TIMEOUT, follow_redirects=True) as client:
        response = client.get(FORECAST, params={
            **LOCATION, 'forecast_days': DAYS, 'wind_speed_unit': 'ms',
            'current': 'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,relative_humidity_2m',
            'hourly': 'temperature_2m,precipitation_probability,precipitation,weather_code',
            'daily': 'sunrise,sunset',
        })
        response.raise_for_status()
        body = response.json()
        air = {}
        try:  # 미세먼지는 실패해도 날씨는 보여줍니다.
            air_response = client.get(AIR_QUALITY, params={**LOCATION, 'current': 'pm10,pm2_5'})
            air_response.raise_for_status()
            air = air_response.json().get('current') or {}
        except (httpx.HTTPError, ValueError):
            pass
    current = body['current']
    hourly = body['hourly']
    by_day = {}
    for index, stamp in enumerate(hourly['time']):
        day, hour = stamp[:10], int(stamp[11:13])
        by_day.setdefault(day, {'am': [], 'pm': []})['am' if hour < 12 else 'pm'].append({
            'temp': hourly['temperature_2m'][index], 'pop': hourly['precipitation_probability'][index],
            'precip': hourly['precipitation'][index], 'code': hourly['weather_code'][index]})
    daily = body.get('daily') or {}
    sun = {day: (rise, sset) for day, rise, sset in zip(daily.get('time', []), daily.get('sunrise', []), daily.get('sunset', []))}
    days = []
    for day in sorted(by_day)[:DAYS]:
        am, pm = summarize(by_day[day]['am']), summarize(by_day[day]['pm'])
        temps = [value for part in (am, pm) if part for value in (part['min'], part['max'])]
        rise, sset = sun.get(day, (None, None))
        days.append({'date': day, 'am': am, 'pm': pm, 'min': min(temps), 'max': max(temps), 'sunrise': rise, 'sunset': sset})
    return {
        'city': '서울',
        'current': {
            'time': current['time'], 'temp': current['temperature_2m'], 'feels': current['apparent_temperature'],
            'code': current['weather_code'], 'precip': current['precipitation'], 'wind': current['wind_speed_10m'],
            'humidity': current['relative_humidity_2m'], 'pm10': air.get('pm10'), 'pm25': air.get('pm2_5')},
        'days': days,
    }


def snapshot():
    """보관된 값이 10분 넘었으면 한 번만 새로 가져옵니다. 동시에 들어온 요청은 같은 결과를 기다립니다."""
    now = time.time()
    with fetch_lock:
        if now - state['fetched'] >= REFRESH_SECONDS and now - state['attempted'] >= RETRY_SECONDS:
            state['attempted'] = now
            try:
                state['data'], state['fetched'], state['stale'] = fetch_weather(), now, False
            except (httpx.HTTPError, ValueError, KeyError, IndexError):
                state['stale'] = state['data'] is not None
        return {**(state['data'] or {}), 'available': state['data'] is not None,
                'stale': state['stale'], 'updatedAt': state['fetched'] or None, 'refreshSeconds': REFRESH_SECONDS}


def warm():
    threading.Thread(target=snapshot, daemon=True).start()
