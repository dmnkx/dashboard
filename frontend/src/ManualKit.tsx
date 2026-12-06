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

export function Code({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(children).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => undefined);
  };
  return <div className="manual-code">
    <pre><code>{children}</code></pre>
    <button type="button" onClick={copy} aria-label="코드 복사" title="복사">
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
  </div>;
}

export function Table({ head, rows }: { head: [string, string]; rows: [string, string][] }) {
  return <div className="manual-table-wrap">
    <table className="manual-table">
      <thead><tr><th>{head[0]}</th><th>{head[1]}</th></tr></thead>
      <tbody>{rows.map(([name, desc]) => <tr key={name}><td><code>{name}</code></td><td>{desc}</td></tr>)}</tbody>
    </table>
  </div>;
}
