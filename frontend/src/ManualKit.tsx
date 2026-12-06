import { useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';

export function ManualHeader({ name, children, repository }: { name: string; children: React.ReactNode; repository: string }) {
  return <header>
    <h2>{name}</h2>
    <p>{children}</p>
    <a className="dashboard-link" href={repository} target="_blank" rel="noreferrer">
      GitHub 저장소 열기<ArrowUpRight size={14} aria-hidden="true" />
    </a>
  </header>;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => undefined);
  };
  return <button type="button" onClick={copy} aria-label={`복사: ${text.split('\n')[0]}`} title="복사">
    {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
  </button>;
}

// 기본은 한 줄마다 복사 버튼을 둡니다. 주석(#)·빈 줄·줄 끝 주석은 복사 대상이 아닙니다.
// JSON 예시나 출력 예시처럼 통째로 의미가 있는 블록은 whole로 한 번에 복사합니다.
export function Code({ children, whole = false }: { children: string; whole?: boolean }) {
  if (whole) {
    return <div className="manual-code">
      <pre><code>{children}</code></pre>
      <CopyButton text={children} />
    </div>;
  }
  return <div className="manual-code manual-code-lines">
    {children.split('\n').map((line, index) => {
      if (line.trim() === '') return <div key={index} className="manual-code-gap" aria-hidden="true" />;
      if (line.trimStart().startsWith('#')) return <div key={index} className="manual-code-comment"><code>{line}</code></div>;
      return <div key={index} className="manual-code-line"><code>{line}</code><CopyButton text={line.replace(/\s{2,}#.*$/, '').trim()} /></div>;
    })}
  </div>;
}

// 스크린샷은 src/manuals/ 에 PNG를 두고 import해서 넘깁니다(Vite가 /assets 로 번들).
export function Screenshot({ src, alt, caption, wide = false }: { src: string; alt: string; caption?: string; wide?: boolean }) {
  return <figure className={wide ? 'manual-shot manual-shot-wide' : 'manual-shot'}>
    <img src={src} alt={alt} loading="lazy" decoding="async" />
    {caption && <figcaption>{caption}</figcaption>}
  </figure>;
}

export function Table({ head, rows }: { head: [string, string]; rows: [string, string][] }) {
  return <div className="manual-table-wrap">
    <table className="manual-table">
      <thead><tr><th>{head[0]}</th><th>{head[1]}</th></tr></thead>
      <tbody>{rows.map(([name, desc]) => <tr key={name}><td><code>{name}</code></td><td>{desc}</td></tr>)}</tbody>
    </table>
  </div>;
}
