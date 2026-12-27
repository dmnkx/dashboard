import { useState, type FormEvent } from 'react';
import { Download, Search } from 'lucide-react';

import { Button } from './components/ui/button';

type Item = { file?: string; n: number; kind: 'image' | 'video'; ext: string; label: string; width: number | null; height: number | null; duration: number | null; preview: boolean };
type Resolved = { job: string; site: string; owner: string; items: Item[] };

const sites: Record<string, string> = { instagram: '인스타그램', youtube: '유튜브', x: 'X', sample: '샘플' };

// 인증하지 않은 방문자에게 보여 주는 예시입니다. 서버나 외부 사이트를 호출하지 않고 정적 샘플 파일만 씁니다.
const SAMPLE_URL = 'https://example.com/sample-post';
const sampleResult: Resolved = {
  job: 'demo', site: 'sample', owner: 'dmnkx',
  items: [
    { n: 1, kind: 'image', ext: 'svg', label: '이미지', width: 1080, height: 810, duration: null, preview: true, file: '/demo/sample-1.svg' },
    { n: 2, kind: 'image', ext: 'svg', label: '이미지', width: 1080, height: 810, duration: null, preview: true, file: '/demo/sample-2.svg' },
    { n: 3, kind: 'image', ext: 'svg', label: '이미지', width: 1080, height: 810, duration: null, preview: true, file: '/demo/sample-3.svg' },
    { n: 4, kind: 'video', ext: 'mp4', label: '동영상', width: 640, height: 360, duration: 4, preview: true, file: '/demo/sample-video.mp4' },
  ],
};

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
}

export function DownloadPanel({ admin, onLogin }: { admin: boolean; onLogin: () => void }) {
  const demo = !admin;
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Resolved | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  async function resolve(event: FormEvent) {
    event.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true);
    setError('');
    setResult(null);
    if (demo) {
      await new Promise((done) => window.setTimeout(done, 500));
      if (url.trim() === SAMPLE_URL) {
        setResult(sampleResult);
        setSelected(new Set(sampleResult.items.map((item) => item.n)));
      } else {
        setError('인증되지 않은 사용자는 샘플 링크만 조회할 수 있습니다. OTP 인증 후 실제 링크를 사용하세요.');
      }
      setBusy(false);
      return;
    }
    try {
      const response = await fetch('/api/dl/resolve', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: url.trim() }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.detail === 'string' ? body.detail : `조회에 실패했습니다 (HTTP ${response.status}).`);
      setResult(body);
      setSelected(new Set((body as Resolved).items.map((item) => item.n)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '조회에 실패했습니다.');
    } finally {
      setBusy(false);
    }
  }

  function toggle(n: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(n)) next.add(n);
      return next;
    });
  }

  function save(numbers: number[]) {
    if (!result || !numbers.length) return;
    const fetchOne = (href: string) => {
      const link = document.createElement('a');
      link.href = href;
      link.download = '';
      document.body.append(link);
      link.click();
      link.remove();
    };
    if (demo) {
      // 샘플은 ZIP 없이 선택한 파일을 하나씩 받습니다.
      numbers.forEach((n, index) => window.setTimeout(() => fetchOne(result.items.find((item) => item.n === n)!.file!), index * 400));
      return;
    }
    fetchOne(`/api/dl/download?job=${encodeURIComponent(result.job)}&items=${numbers.join(',')}`);
  }

  const chosen = result ? result.items.filter((item) => selected.has(item.n)).map((item) => item.n) : [];

  return <article className="manual-panel dl-panel">
    <header>
      <h2>미디어 다운로드</h2>
      <p>인스타그램·유튜브·X 게시물 링크를 넣으면 이미지와 동영상을 보여 드립니다. 필요한 것만 골라 받으세요. 계정 전체나 재생목록은 지원하지 않습니다.</p>
    </header>
    {demo && <aside className="dl-demo" role="note">
      <strong>인증되지 않은 사용자는 사용할 수 없습니다.</strong>
      <span>아래는 동작을 보여 드리는 예시 화면입니다. 샘플 링크를 조회하면 샘플 이미지·동영상 목록이 나오고, 필요한 것만 골라 받을 수 있습니다. 실제 링크는 OTP 인증 후 이용할 수 있습니다.</span>
      <span className="dl-demo-actions">
        <Button type="button" variant="outline" size="sm" onClick={() => { setUrl(SAMPLE_URL); setError(''); }}>샘플 링크 넣기</Button>
        <Button type="button" size="sm" onClick={onLogin}>OTP 인증</Button>
      </span>
    </aside>}
    <form className="dl-form" onSubmit={resolve}>
      <input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder={demo ? `샘플 링크: ${SAMPLE_URL}` : 'https://… 게시물 링크'} aria-label="게시물 링크"
        autoComplete="off" spellCheck={false} maxLength={500} />
      <Button type="submit" disabled={busy || !url.trim()}><Search size={14} aria-hidden="true" />{busy ? '조회 중…' : '조회'}</Button>
    </form>
    {busy && <p className="dl-note">링크를 확인하는 중입니다. 유튜브는 몇 초 걸릴 수 있습니다.</p>}
    {error && <p className="resource-error" role="alert">{error}</p>}
    {result && <section aria-label="조회 결과">
      <h3>{sites[result.site] ?? result.site} · {result.owner} · {result.items.length}개</h3>
      <div className="dl-actions">
        <Button type="button" onClick={() => save(chosen)} disabled={!chosen.length}>
          <Download size={14} aria-hidden="true" />선택 {chosen.length}개 받기{chosen.length > 1 && !demo ? ' (ZIP)' : ''}
        </Button>
        <Button type="button" variant="outline" onClick={() => setSelected(new Set(result.items.map((item) => item.n)))}>전체 선택</Button>
        <Button type="button" variant="outline" onClick={() => setSelected(new Set())}>선택 해제</Button>
      </div>
      <ul className="dl-grid">
        {result.items.map((item) => {
          const source = item.file ?? `/api/dl/preview/${encodeURIComponent(result.job)}/${item.n}`;
          const video = item.kind === 'video';
          // 유튜브 동영상은 썸네일만 미리 보여 주고, 직접 재생 가능한 항목만 재생기를 씁니다.
          const playable = video && (demo || result.site !== 'youtube');
          return <li key={item.n} className={selected.has(item.n) ? 'dl-card dl-card-on' : 'dl-card'}>
            <div className="dl-thumb">
              {!item.preview ? <span className="dl-nothumb">미리보기 없음</span>
                : playable ? <video src={`${source}#t=0.1`} controls preload="metadata" playsInline />
                  : <img src={source} alt={`${item.label} ${item.n}`} loading="lazy" />}
            </div>
            <label className="dl-meta">
              <input type="checkbox" checked={selected.has(item.n)} onChange={() => toggle(item.n)} />
              <span>{item.n}. {item.label}</span>
              <small>{item.ext.toUpperCase()}{item.width && item.height ? ` · ${item.width}×${item.height}` : ''}{item.duration ? ` · ${duration(item.duration)}` : ''}</small>
            </label>
            <Button type="button" variant="outline" size="sm" onClick={() => save([item.n])}><Download size={13} aria-hidden="true" />이 항목만</Button>
          </li>;
        })}
      </ul>
      <p className="dl-note">{demo ? '샘플 파일은 이 사이트에 직접 만들어 둔 것입니다.' : '조회 결과는 30분 뒤 사라집니다. 저작권과 각 서비스의 이용 약관을 지켜 본인이 받을 권리가 있는 콘텐츠만 개인적인 용도로 사용하세요.'}</p>
    </section>}
  </article>;
}
