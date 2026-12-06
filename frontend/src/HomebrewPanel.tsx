import type { MouseEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Code } from './ManualKit';

export type HomebrewTool = { path: string; name: string; summary: string; install: string };

export function HomebrewPanel({ tools, navigate }: {
  tools: HomebrewTool[];
  navigate: (event: MouseEvent<HTMLAnchorElement>, path: string) => void;
}) {
  return <article className="manual-panel">
    <header>
      <h2>Homebrew</h2>
      <p>dmnkx가 만든 도구를 Homebrew로 설치할 수 있습니다. 도구를 고르면 설치와 사용 방법을 볼 수 있습니다.</p>
    </header>
    {tools.map((tool) => <section key={tool.path} aria-label={tool.name}>
      <h3><a href={tool.path} onClick={(event) => navigate(event, tool.path)}>{tool.name}</a></h3>
      <p>{tool.summary}</p>
      <Code>{tool.install}</Code>
    </section>)}
    <p>모든 도구는 <code>brew tap</code> → <code>brew trust</code> → <code>brew install</code> 순서로 설치합니다. <code>trust</code>를 건너뛰면 설치되지 않습니다.</p>
    <p>Homebrew가 없다면 <a href="https://brew.sh" target="_blank" rel="noreferrer">brew.sh<ArrowUpRight size={12} aria-hidden="true" /></a>에서 먼저 설치하세요.</p>
  </article>;
}
