"""링크의 이미지·동영상을 조회하고 선택한 항목만 내려받는 작업 서버입니다.

dmnkx-dl과 같은 범위(인스타그램·유튜브·X 개별 게시물)를 지원합니다.
1단계 /resolve가 항목 목록을 만들고, 2단계 /download가 고른 항목만 파일(여러 개면 ZIP)로 돌려줍니다.
"""
import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import zipfile
from datetime import date
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from starlette.background import BackgroundTask

JOB_TTL = 30 * 60
MAX_JOBS = 50
MAX_BYTES = 500 * 1024 ** 2
ALLOWED_HOSTS = ('cdninstagram.com', 'fbcdn.net', 'twimg.com', 'ytimg.com', 'ggpht.com', 'googleusercontent.com')
VIDEO_EXTENSIONS = {'mp4', 'mov', 'webm', 'm4v', 'mkv'}
ID = re.compile(r'^[A-Za-z0-9_-]+$')

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
jobs: dict[str, dict] = {}
jobs_lock = threading.Lock()
slots = threading.BoundedSemaphore(2)


class Bad(Exception):
    pass


def parse(raw):
    """링크를 검사해 (사이트, 정규화한 주소, 식별자)를 돌려줍니다. dmnkx-dl의 target.rs와 같은 규칙입니다."""
    url = urlsplit(raw.strip())
    if url.scheme not in ('http', 'https') or url.username or url.password:
        raise Bad('https://로 시작하는 링크를 입력하세요')
    try:
        if url.port:
            raise Bad('올바른 주소가 아닙니다')
    except ValueError:
        raise Bad('올바른 주소가 아닙니다') from None
    host = (url.hostname or '').lower()
    parts = url.path.strip('/').split('/') if url.path.strip('/') else []
    if not parts:
        raise Bad('게시물 주소가 필요합니다')

    if host in ('instagram.com', 'www.instagram.com', 'm.instagram.com'):
        invalid = Bad('인스타그램 게시물 또는 릴스 링크를 입력하세요')
        if len(parts) == 2:
            kind, code = parts
        elif len(parts) == 3 and re.fullmatch(r'[A-Za-z0-9._]+', parts[0]):
            _, kind, code = parts
        else:
            raise invalid
        if kind not in ('p', 'tv', 'reel', 'reels') or not ID.match(code):
            raise invalid
        kind = 'reel' if kind in ('reel', 'reels') else kind
        return 'instagram', f'https://www.instagram.com/{kind}/{code}/', code

    if host in ('x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'mobile.x.com'):
        invalid = Bad('X 게시물의 /status/ 링크를 입력하세요')
        if parts[:3] == ['i', 'web', 'status'] and len(parts) >= 4:
            user, tail = 'i/web', parts[3:]
        elif len(parts) >= 3 and parts[1] == 'status' and ID.match(parts[0]):
            user, tail = parts[0], parts[2:]
        else:
            raise invalid
        tweet, suffix = tail[0], tail[1:]
        if not tweet.isdigit() or not tweet.isascii():
            raise invalid
        if suffix and not (len(suffix) == 2 and suffix[0] in ('photo', 'video') and suffix[1].isdigit()):
            raise invalid
        return 'x', f'https://x.com/{user}/status/{tweet}', tweet

    def video(code):
        if len(code) == 11 and ID.match(code):
            return 'youtube', f'https://www.youtube.com/watch?v={code}', code
        raise Bad('유튜브 영상 ID를 확인하세요')

    if host in ('youtu.be', 'www.youtu.be'):
        if len(parts) != 1:
            raise Bad('잘못된 유튜브 공유 링크입니다')
        return video(parts[0])
    if host in ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'):
        if parts == ['watch']:
            return video((parse_qs(url.query).get('v') or [''])[0])
        if len(parts) == 2 and parts[0] in ('shorts', 'live', 'embed'):
            return video(parts[1])
        if len(parts) == 2 and parts[0] == 'post' and ID.match(parts[1]):
            return 'youtube-post', f'https://www.youtube.com/post/{parts[1]}', parts[1]
        raise Bad('유튜브 동영상, 쇼츠 또는 게시물 링크를 입력하세요')
    raise Bad('인스타그램, 유튜브 또는 X 링크를 입력하세요')


def allowed(url):
    parsed = urlsplit(url)
    host = parsed.hostname or ''
    return parsed.scheme == 'https' and any(host == h or host.endswith('.' + h) for h in ALLOWED_HOSTS)


def extension_of(url, fallback):
    suffix = Path(urlsplit(url).path).suffix.lstrip('.').lower()
    return suffix if re.fullmatch(r'[a-z0-9]{2,4}', suffix) else fallback


def item(url, kind, ext, label, preview=None, **extra):
    if not allowed(url) or (preview and not allowed(preview)):
        raise Bad('허용되지 않은 미디어 주소입니다')
    return {'url': url, 'kind': kind, 'ext': ext, 'label': label, 'preview': preview, **extra}


def run(command, cwd=None, timeout=120):
    try:
        return subprocess.run(command, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise Bad('시간이 너무 오래 걸려 중단했습니다') from None


GALLERY = ['gallery-dl', '--config-ignore', '--no-input', '--cache-file', ':memory:']


def via_gallery(url, site):
    options = ['-o', 'extractor.instagram.videos=merged'] if site == 'instagram' else []
    result = run([*GALLERY, *options, '-j', '--', url])
    try:
        entries = json.loads(result.stdout)
    except ValueError:
        entries = []
    owner, items = 'unknown', []
    for entry in entries:
        if entry[0] != 3 or len(entry) < 3:
            continue
        meta = entry[2]
        owner = (meta.get('author') or {}).get('name') or meta.get('username') or owner
        ext = str(meta.get('extension') or extension_of(entry[1], 'jpg')).lower()
        kind = 'video' if ext in VIDEO_EXTENSIONS else 'image'
        label = '동영상' if kind == 'video' else '이미지'
        items.append(item(entry[1], kind, ext, label, width=meta.get('width'), height=meta.get('height')))
    if not items:
        if site == 'instagram':
            raise Bad('이 인스타그램 게시물에서 미디어를 찾지 못했습니다. 로그인이 필요한 비공개 게시물일 수 있습니다')
        raise Bad('이 게시물에서 이미지나 동영상을 찾지 못했습니다')
    return owner, 'x' if site == 'x' else site, items


def via_instaloader(code):
    import instaloader

    loader = instaloader.Instaloader(max_connection_attempts=1, request_timeout=30, quiet=True)
    post = instaloader.Post.from_shortcode(loader.context, code)
    nodes = list(post.get_sidecar_nodes()) if post.typename == 'GraphSidecar' else [
        instaloader.PostSidecarNode(post.is_video, post.url, post.video_url if post.is_video else None)]
    if not nodes or len(nodes) != post.mediacount:
        raise ValueError('incomplete post')
    items = []
    for node in nodes:
        if node.is_video:
            items.append(item(node.video_url, 'video', 'mp4', '동영상', preview=node.display_url))
        else:
            items.append(item(node.display_url, 'image', extension_of(node.display_url, 'jpg'), '이미지'))
    return post.owner_username, items


def instagram(url, code):
    try:
        owner, items = via_instaloader(code)
        return owner, items
    except Exception:  # 공개 조회가 막히면 gallery-dl로 다시 시도합니다.
        owner, _, items = via_gallery(url, 'instagram')
        return owner, items


def youtube_post(code):
    with httpx.Client(timeout=30, headers={'User-Agent': 'Mozilla/5.0'}) as client:
        page = client.get(f'https://www.youtube.com/post/{code}')
        page.raise_for_status()
        for fragment in page.text.split('"backstagePostRenderer":')[1:]:
            post, _ = json.JSONDecoder().raw_decode(fragment.lstrip())
            if post.get('postId') != code:
                continue
            author = post.get('authorEndpoint', {}).get('browseEndpoint', {})
            owner = author.get('canonicalBaseUrl', '').removeprefix('/@') or author.get('browseId') or 'unknown'
            attachment = post.get('backstageAttachment', {})
            images = attachment.get('postMultiImageRenderer', {}).get('images', [attachment])
            items = []
            for image in images:
                versions = image.get('backstageImageRenderer', {}).get('image', {}).get('thumbnails', [])
                if versions:
                    best = max(versions, key=lambda v: v.get('width', 0))
                    items.append(item(best['url'], 'image', 'jpg', '이미지', width=best.get('width'), height=best.get('height')))
            if items:
                return owner, items
    raise Bad('공개 이미지 게시물을 찾을 수 없습니다')


def youtube(url, code):
    result = run(['yt-dlp', '--ignore-config', '--no-cache-dir', '--no-playlist', '--js-runtimes', 'node', '-J', '--', url])
    try:
        info = json.loads(result.stdout)
    except ValueError:
        raise Bad('유튜브 영상을 불러오지 못했습니다. 비공개이거나 지역 제한 영상일 수 있습니다') from None
    owner = info.get('uploader_id') or info.get('channel') or 'unknown'
    height = max((f.get('height') or 0 for f in info.get('formats', [])), default=0)
    thumbnail = info.get('thumbnail')
    preview = thumbnail if thumbnail and allowed(thumbnail) else None
    items = [{'url': url, 'kind': 'video', 'ext': 'mp4', 'ytdlp': True, 'preview': preview,
              'label': f'동영상 {height}p' if height else '동영상', 'duration': info.get('duration'),
              'title': info.get('title')}]
    if preview:
        items.append(item(preview, 'image', extension_of(preview, 'jpg'), '썸네일'))
    return owner, items


def clean(name):
    return re.sub(r'[^A-Za-z0-9._-]', '_', name.lstrip('@'))[:60] or 'unknown'


def prune():
    now = time.monotonic()
    with jobs_lock:
        for key in [k for k, v in jobs.items() if now - v['at'] > JOB_TTL]:
            del jobs[key]
        while len(jobs) >= MAX_JOBS:
            del jobs[min(jobs, key=lambda k: jobs[k]['at'])]


@app.post('/resolve')
def resolve(body: dict):
    return resolve_job(str(body.get('url', '')))


def resolve_job(link):
    try:
        site, url, code = parse(link)
    except Bad as error:
        raise HTTPException(400, str(error)) from None
    if not slots.acquire(timeout=30):
        raise HTTPException(429, '처리 중인 작업이 많습니다. 잠시 뒤 다시 시도하세요')
    try:
        if site == 'instagram':
            owner, items = instagram(url, code)
        elif site == 'x':
            owner, _, items = via_gallery(url, 'x')
        elif site == 'youtube':
            owner, items = youtube(url, code)
        else:
            owner, items = youtube_post(code)
    except Bad as error:
        raise HTTPException(422, str(error)) from None
    except Exception:
        raise HTTPException(502, '링크를 불러오지 못했습니다. 삭제되었거나 공개되지 않은 게시물일 수 있습니다') from None
    finally:
        slots.release()
    prune()
    job = secrets.token_urlsafe(16)
    with jobs_lock:
        jobs[job] = {'at': time.monotonic(), 'site': 'youtube' if site.startswith('youtube') else site,
                     'owner': clean(owner), 'items': items}
    return {
        'job': job, 'site': jobs[job]['site'], 'owner': owner,
        'items': [{'n': n, 'kind': i['kind'], 'ext': i['ext'], 'label': i['label'],
                   'width': i.get('width'), 'height': i.get('height'), 'duration': i.get('duration'),
                   'preview': bool(i.get('preview') or not i.get('ytdlp'))}
                  for n, i in enumerate(items, 1)],
    }


def find(job, number):
    with jobs_lock:
        entry = jobs.get(job)
    if not entry or time.monotonic() - entry['at'] > JOB_TTL:
        raise HTTPException(404, '조회 결과가 만료되었습니다. 링크를 다시 조회하세요')
    if not 1 <= number <= len(entry['items']):
        raise HTTPException(404, '항목을 찾을 수 없습니다')
    return entry, entry['items'][number - 1]


@app.get('/preview/{job}/{number}')
def preview(job: str, number: int, request: Request):
    _, found = find(job, number)
    source = found.get('preview') or (None if found.get('ytdlp') else found['url'])
    if not source or not allowed(source):
        raise HTTPException(404, '미리보기가 없습니다')
    headers = {'Range': request.headers['range']} if 'range' in request.headers else {}
    client = httpx.Client(timeout=30)
    upstream = client.send(client.build_request('GET', source, headers=headers), stream=True)
    if upstream.status_code not in (200, 206):
        upstream.close()
        client.close()
        raise HTTPException(502, '미리보기를 불러오지 못했습니다')
    passed = {k: v for k, v in upstream.headers.items()
              if k.lower() in ('content-type', 'content-length', 'content-range', 'accept-ranges')}
    return StreamingResponse(upstream.iter_raw(), status_code=upstream.status_code, headers={**passed, 'Cache-Control': 'private, max-age=600'},
                             background=BackgroundTask(lambda: (upstream.close(), client.close())))


def fetch(found, directory, stem):
    """항목 하나를 임시 폴더에 저장하고 경로를 돌려줍니다."""
    if found.get('ytdlp'):
        result = run(['yt-dlp', '--ignore-config', '--no-cache-dir', '--no-playlist', '--no-overwrites',
                      '--format-sort', 'ext:mp4:m4a', '--no-progress', '--js-runtimes', 'node',
                      '--max-filesize', '500M', '--output', str(directory / f'{stem}.%(ext)s'), '--', found['url']],
                     timeout=900)
        files = [p for p in directory.glob(f'{stem}.*') if p.suffix not in ('.part', '.ytdl')]
        if result.returncode or not files:
            raise Bad('동영상을 내려받지 못했습니다')
        return files[0]
    path = directory / f"{stem}.{found['ext']}"
    with httpx.stream('GET', found['url'], timeout=60) as response:
        if response.status_code != 200:
            raise Bad('미디어를 내려받지 못했습니다')
        size = 0
        with open(path, 'wb') as out:
            for chunk in response.iter_bytes(1 << 16):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise Bad('파일이 너무 큽니다 (최대 500MB)')
                out.write(chunk)
    if not path.stat().st_size:
        raise Bad('빈 파일입니다')
    return path


@app.get('/download')
def download(job: str, items: str):
    try:
        numbers = sorted({int(n) for n in items.split(',') if n})
    except ValueError:
        raise HTTPException(400, '항목 번호가 올바르지 않습니다') from None
    if not numbers or len(numbers) > 50:
        raise HTTPException(400, '내려받을 항목을 선택하세요')
    entry, _ = find(job, numbers[0])
    for n in numbers:
        find(job, n)
    if not slots.acquire(timeout=30):
        raise HTTPException(429, '처리 중인 작업이 많습니다. 잠시 뒤 다시 시도하세요')
    directory = Path(tempfile.mkdtemp(prefix='dl-'))
    cleanup = BackgroundTask(shutil.rmtree, directory, ignore_errors=True)
    try:
        base = f"{entry['site']}_{entry['owner']}_{date.today():%Y%m%d}"
        many = len(entry['items']) > 1
        saved = []
        for n in numbers:
            stem = f'{base}_{n:02}' if many else base
            saved.append(fetch(entry['items'][n - 1], directory, stem))
        if len(saved) == 1:
            return FileResponse(saved[0], filename=saved[0].name, background=cleanup)
        archive = directory / f'{base}.zip'
        with zipfile.ZipFile(archive, 'w', zipfile.ZIP_STORED) as bundle:
            for path in saved:
                bundle.write(path, path.name)
        return FileResponse(archive, filename=archive.name, background=cleanup)
    except Bad as error:
        shutil.rmtree(directory, ignore_errors=True)
        raise HTTPException(422, str(error)) from None
    except Exception:
        shutil.rmtree(directory, ignore_errors=True)
        raise HTTPException(502, '내려받지 못했습니다') from None
    finally:
        slots.release()


@app.get('/health')
def health():
    return JSONResponse({'ok': True})


if __name__ == '__main__':
    uvicorn.run(app, host=os.environ.get('DL_BIND', '0.0.0.0'), port=int(os.environ.get('DL_PORT', '3010')), log_level='warning')
