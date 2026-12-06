"""기술 소식: Hacker News 인기글, 국내 기술 블로그 새 글, 보안 취약점(CISA KEV).

제목, 링크, 출처, 시각만 보관해 보여 줍니다(본문은 가져오지 않음). 출처별로 보관 시간을 두고
방문자 요청 시점에 만료된 것만 한 번 새로 가져오며, 실패하면 마지막 값을 유지합니다.
"""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from xml.etree import ElementTree

import httpx

TIMEOUT = 6.0
MAX_BYTES = 2 * 1024 * 1024
HEADERS = {'User-Agent': 'MINIPC-Dashboard/1.0', 'Accept': 'application/json, application/atom+xml, application/rss+xml, */*'}
RETRY_SECONDS = 60
HN_COUNT = 20
BLOG_PER_FEED = 8
BLOG_TOTAL = 24
KEV_COUNT = 20
ATOM = '{http://www.w3.org/2005/Atom}'
BLOGS = [
    ('네이버 D2', 'https://d2.naver.com/d2.atom'),
    ('카카오 테크', 'https://tech.kakao.com/feed/'),
    ('토스 테크', 'https://toss.tech/rss.xml'),
]


def clean_link(link):
    parsed = urlparse(link or '')
    if parsed.scheme not in ('http', 'https') or not parsed.netloc:
        return None
    query = [(key, value) for key, value in parse_qsl(parsed.query) if not key.startswith('utm_')]
    return urlunparse(parsed._replace(query=urlencode(query)))


def iso(moment):
    return moment.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def parse_date(text):
    if not text:
        return None
    text = text.strip()
    try:
        return iso(datetime.fromisoformat(text.replace('Z', '+00:00')))
    except ValueError:
        pass
    try:
        return iso(parsedate_to_datetime(text))
    except (TypeError, ValueError):
        return None


def fetch_hacker_news(client):
    ids = client.get('https://hacker-news.firebaseio.com/v0/topstories.json').json()[:HN_COUNT]

    def one(story_id):
        return client.get(f'https://hacker-news.firebaseio.com/v0/item/{story_id}.json').json()

    with ThreadPoolExecutor(max_workers=8) as pool:
        stories = list(pool.map(one, ids))
    items = []
    for story in stories:
        if not story or story.get('dead') or story.get('deleted') or not story.get('title'):
            continue
        discussion = f"https://news.ycombinator.com/item?id={story['id']}"
        items.append({'id': str(story['id']), 'title': ' '.join(story['title'].split()), 'link': clean_link(story.get('url')) or discussion,
                      'source': 'Hacker News', 'meta': f"{story.get('score', 0)}점 · 댓글 {story.get('descendants', 0)}",
                      'published': iso(datetime.fromtimestamp(story['time'], timezone.utc)), 'discussion': discussion})
    return items


def parse_feed(body, source):
    # 외부 엔티티·DTD가 든 문서는 받지 않습니다.
    head = body[:2048].lower()
    if b'<!doctype' in head or b'<!entity' in body[:8192].lower():
        raise ValueError('지원하지 않는 피드')
    root = ElementTree.fromstring(body)
    items = []
    entries = root.findall(ATOM + 'entry') or root.findall('./channel/item')
    for entry in entries:
        if entry.tag == ATOM + 'entry':
            link = next((element.get('href') for element in entry.findall(ATOM + 'link')
                         if element.get('rel', 'alternate') == 'alternate'), None)
            title = entry.findtext(ATOM + 'title')
            date = entry.findtext(ATOM + 'published') or entry.findtext(ATOM + 'updated')
            ident = entry.findtext(ATOM + 'id')
        else:
            link, title = entry.findtext('link'), entry.findtext('title')
            date, ident = entry.findtext('pubDate'), entry.findtext('guid')
        link = clean_link(link)
        title = ' '.join((title or '').split())
        if not link or not title:
            continue
        items.append({'id': ident or link, 'title': title, 'link': link, 'source': source, 'meta': source,
                      'published': parse_date(date)})
    items.sort(key=lambda item: item['published'] or '', reverse=True)
    return items[:BLOG_PER_FEED]


def fetch_blogs(client):
    def one(feed):
        source, url = feed
        try:
            response = client.get(url)
            response.raise_for_status()
            if len(response.content) > MAX_BYTES:
                return []
            return parse_feed(response.content, source)
        except (httpx.HTTPError, ElementTree.ParseError, ValueError):
            return None

    with ThreadPoolExecutor(max_workers=len(BLOGS)) as pool:
        results = list(pool.map(one, BLOGS))
    if all(result is None for result in results):
        raise ValueError('모든 블로그 피드 실패')
    merged = [item for result in results if result for item in result]
    merged.sort(key=lambda item: item['published'] or '', reverse=True)
    return merged[:BLOG_TOTAL]


def fetch_security(client):
    response = client.get('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json')
    response.raise_for_status()
    entries = sorted(response.json()['vulnerabilities'], key=lambda entry: entry['dateAdded'], reverse=True)[:KEV_COUNT]
    items = []
    for entry in entries:
        name = ' '.join((entry.get('vulnerabilityName') or '').split())
        items.append({'id': entry['cveID'], 'title': f"{entry['cveID']} · {entry.get('vendorProject', '')} {entry.get('product', '')}".strip(),
                      'link': f"https://nvd.nist.gov/vuln/detail/{entry['cveID']}", 'source': 'CISA KEV',
                      'meta': name[:120] + ('…' if len(name) > 120 else ''), 'published': f"{entry['dateAdded']}T00:00:00Z"})
    return items


class Source:
    def __init__(self, name, ttl, fetch):
        self.name, self.ttl, self.fetch = name, ttl, fetch
        self.data, self.fetched, self.attempted, self.stale = None, 0.0, 0.0, False


SOURCES = {'hn': Source('hn', 300, fetch_hacker_news), 'blogs': Source('blogs', 900, fetch_blogs),
           'security': Source('security', 1800, fetch_security)}
lock = threading.Lock()


def snapshot(name):
    source = SOURCES[name]
    with lock:
        now = time.time()
        if now - source.fetched >= source.ttl and now - source.attempted >= RETRY_SECONDS:
            source.attempted = now
            try:
                with httpx.Client(timeout=TIMEOUT, headers=HEADERS, follow_redirects=True) as client:
                    source.data, source.fetched, source.stale = source.fetch(client), time.time(), False
            except (httpx.HTTPError, ElementTree.ParseError, ValueError, KeyError, IndexError, TypeError):
                source.stale = source.data is not None
        return {'items': source.data or [], 'available': source.data is not None, 'stale': source.stale,
                'updatedAt': source.fetched or None}
