"""GitHub 공개 활동(커밋, 이슈, PR 등)을 10분마다 수집해 PostgreSQL에 저장하고 조회합니다.

- 공개 이벤트만 가져오므로 비공개 저장소의 활동은 포함되지 않습니다.
- 푸시 이벤트에는 커밋 목록이 없어서, 새 푸시마다 비교 API로 커밋 제목을 가져옵니다.
- 같은 활동은 id로 중복을 막습니다. DB나 GitHub에 접속하지 못해도 다른 기능은 그대로 동작합니다.
"""

import os
import threading
import time
from datetime import datetime

import httpx
import psycopg

import history

GITHUB = 'https://api.github.com'
USER = os.environ.get('DASHBOARD_GITHUB_USER', 'dmnkx')
INTERVAL_SECONDS = 600
TIMEOUT = 8.0
FIRST_PAGES = 3  # 처음 수집할 때만 과거 이벤트를 더 가져옵니다(최대 300건).
MAX_COMMITS_PER_PUSH = 20
HEADERS = {'Accept': 'application/vnd.github+json', 'User-Agent': 'dashboard-activity'}

SCHEMA = '''
CREATE TABLE IF NOT EXISTS activity_events (
    id     text        PRIMARY KEY,
    ts     timestamptz NOT NULL,
    kind   text        NOT NULL,
    repo   text        NOT NULL,
    title  text        NOT NULL,
    url    text,
    detail text
);
CREATE INDEX IF NOT EXISTS activity_events_ts ON activity_events (ts DESC);
'''


def first_line(message):
    return (message or '').strip().split('\n', 1)[0][:200]


def commits_of_push(client, event):
    repo, payload = event['repo']['name'], event['payload']
    head, before = payload.get('head'), payload.get('before') or ''
    if not head:
        return []
    if before.strip('0'):
        response = client.get(f'{GITHUB}/repos/{repo}/compare/{before}...{head}')
        if response.status_code == 200:
            return response.json().get('commits', [])[-MAX_COMMITS_PER_PUSH:]
    response = client.get(f'{GITHUB}/repos/{repo}/commits/{head}')
    return [response.json()] if response.status_code == 200 else []


def rows_of_event(client, event):
    kind, repo, payload = event['type'], event['repo']['name'], event.get('payload') or {}
    when = event['created_at']
    if kind == 'PushEvent':
        for commit in commits_of_push(client, event):
            info = commit.get('commit') or {}
            yield (f"commit:{commit['sha']}", (info.get('committer') or {}).get('date') or when, 'commit', repo,
                   first_line(info.get('message')), commit.get('html_url'), commit['sha'][:7])
    elif kind == 'IssuesEvent' and payload.get('action') in ('opened', 'closed', 'reopened'):
        issue = payload['issue']
        yield (f"event:{event['id']}", when, f"issue-{payload['action']}", repo, first_line(issue.get('title')),
               issue.get('html_url'), f"#{issue.get('number')}")
    elif kind == 'PullRequestEvent' and payload.get('action') in ('opened', 'closed'):
        pull = payload['pull_request']
        state = 'pr-merged' if pull.get('merged') else f"pr-{payload['action']}"
        yield (f"event:{event['id']}", when, state, repo, first_line(pull.get('title')), pull.get('html_url'),
               f"#{pull.get('number')}")
    elif kind == 'ReleaseEvent' and payload.get('action') == 'published':
        release = payload['release']
        yield (f"event:{event['id']}", when, 'release', repo, first_line(release.get('name') or release.get('tag_name')),
               release.get('html_url'), release.get('tag_name'))
    elif kind == 'CreateEvent' and payload.get('ref_type') == 'repository':
        yield (f"event:{event['id']}", when, 'repo-created', repo, repo.split('/')[-1], f'https://github.com/{repo}', None)


def parse_time(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def collect_once(connection, state):
    # 이미 처리한 이벤트는 건너뜁니다. 시작 직후에는 DB의 가장 최근 시각을 기준으로 삼아, 앱을 다시 시작해도
    # 푸시 이벤트마다 커밋을 다시 조회하느라 GitHub 호출 한도(인증 없이 시간당 60회)를 쓰지 않습니다.
    if 'floor' not in state:
        with connection.cursor() as cursor:
            cursor.execute('SELECT max(ts) FROM activity_events')
            state['floor'] = cursor.fetchone()[0]
    floor = state['floor']
    first = floor is None and state.get('seeded') is not True
    pages = FIRST_PAGES if first else 1
    inserted = 0
    newest = None
    with httpx.Client(timeout=TIMEOUT, headers=HEADERS, follow_redirects=True) as client:
        for page in range(1, pages + 1):
            headers = {'If-None-Match': state['etag']} if page == 1 and state.get('etag') else {}
            response = client.get(f'{GITHUB}/users/{USER}/events/public', params={'per_page': 100, 'page': page}, headers=headers)
            if response.status_code == 304:
                return 0
            response.raise_for_status()
            if page == 1:
                state['etag'] = response.headers.get('etag')
            events = response.json()
            if not events:
                break
            page_newest = max(parse_time(event['created_at']) for event in events)
            newest = page_newest if newest is None or page_newest > newest else newest
            for event in events:
                if floor is not None and parse_time(event['created_at']) <= floor:
                    continue
                for row in rows_of_event(client, event):
                    with connection.cursor() as cursor:
                        cursor.execute(
                            'INSERT INTO activity_events (id, ts, kind, repo, title, url, detail) '
                            'VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING', row)
                        inserted += cursor.rowcount
    state['seeded'] = True
    if newest is not None and (state['floor'] is None or newest > state['floor']):
        state['floor'] = newest
    return inserted


def collect_forever():
    connection, state = None, {}
    while True:
        started = time.monotonic()
        try:
            if connection is None or connection.closed:
                connection = history.connect()
                with connection.cursor() as cursor:
                    cursor.execute(SCHEMA)
            collect_once(connection, state)
        except (psycopg.Error, httpx.HTTPError, OSError, KeyError, ValueError):
            if connection is not None:
                try:
                    connection.close()
                except psycopg.Error:
                    pass
            connection = None
        time.sleep(max(1.0, INTERVAL_SECONDS - (time.monotonic() - started)))


def start():
    threading.Thread(target=collect_forever, daemon=True).start()


def query(limit=300):
    try:
        with history.connect() as connection, connection.cursor() as cursor:
            cursor.execute(
                'SELECT id, extract(epoch FROM ts)::bigint, kind, repo, title, url, detail '
                'FROM activity_events ORDER BY ts DESC LIMIT %s', (limit,))
            return [{'id': i, 't': t, 'kind': k, 'repo': r, 'title': title, 'url': url, 'detail': d}
                    for i, t, k, r, title, url, d in cursor.fetchall()]
    except psycopg.Error:
        return None
