import { SkeletonCards } from './Skeleton';
import { useEffect, useState } from 'react';
import { readThemeMode } from './theme';
import {
  ArrowLeft, BrainCircuit, Container, ExternalLink, FileInput, Globe, Layers, MessageSquareText, MonitorCheck, Play,
  Smartphone, TabletSmartphone, Workflow, type LucideIcon,
} from 'lucide-react';

export type PortfolioItem = {
  id: string;
  file: string;
  label: string;
  group: string;
  desc: string;
  icon: string;
};

const publicSite = 'https://stat.dmnkx.com';
const githubProfile = 'https://github.com/dmnkx';
const groups = [
  { id: 'infra', label: 'Infra' },
  { id: 'ci', label: 'CI/CD' },
  { id: 'qa', label: 'QA' },
  { id: 'frontend', label: 'Frontend' },
  { id: 'mobile', label: 'Mobile' },
  { id: 'ml', label: 'ML / Data' },
];
const icons: Record<string, LucideIcon> = {
  batch: Layers,
  docker: Container,
  importer: FileInput,
  jenkins: Workflow,
  actions: Play,
  playwright: MonitorCheck,
  android: Smartphone,
  apple: TabletSmartphone,
  review: MessageSquareText,
  ml: BrainCircuit,
  web: Globe,
};

// 원본 사이트의 예전 그룹 이름도 받아 줍니다.
function groupOf(item: PortfolioItem) {
  if (item.group === 'web') return 'frontend';
  return groups.some((group) => group.id === item.group) ? item.group : 'mobile';
}

function readSelected() {
  return new URLSearchParams(window.location.search).get('p');
}

export function PortfolioPanel({ items, error }: { items: PortfolioItem[] | null; error: string | null }) {
  const [selected, setSelected] = useState(readSelected);

  useEffect(() => {
    const onPopState = () => setSelected(readSelected());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const current = items?.find((item) => item.id === selected) ?? null;

  useEffect(() => {
    document.title = current ? `${current.label} · 포트폴리오 · DMNKX` : '포트폴리오 · DMNKX';
  }, [current]);

  function open(id: string | null) {
    const url = id ? `/portfolio?p=${encodeURIComponent(id)}` : '/portfolio';
    window.history.pushState(null, '', url);
    // 탐색기 강조 등 같은 주소를 보는 다른 컴포넌트도 갱신되게 알립니다.
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  if (current) {
    return <div className="portfolio-viewer">
      <div className="portfolio-toolbar">
        <a className="portfolio-back" href="/portfolio" onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          open(null);
        }}>
          <ArrowLeft size={15} aria-hidden="true" />목록으로
        </a>
        <span className="portfolio-file">{current.file}</span>
        <a className="portfolio-external" href={`${publicSite}/${current.file}`} target="_blank" rel="noreferrer">
          <ExternalLink size={14} aria-hidden="true" />새 탭에서 열기
        </a>
      </div>
      {/* 외부 CDN 스크립트가 대시보드에 접근하지 못하도록 allow-same-origin 없이 격리합니다. */}
      <iframe key={current.id} className="portfolio-frame" title={`${current.label} 포트폴리오`}
        src={`/portfolio-files/${current.file}?theme=${readThemeMode()}`}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" />
    </div>;
  }

  return <div className="portfolio-landing">
    <header className="portfolio-intro">
      <h2 className="portfolio-name">dmnk.x</h2>
      <a className="portfolio-github" href={githubProfile} target="_blank" rel="noreferrer">github.com/dmnkx</a>
      <p>IaC·CI/CD·자동화 인프라, 웹·모바일 앱, ML 실험을 정리한 문서 모음입니다.</p>
    </header>
    {!items && (error ? <p className="update resource-error" role="status">{error}</p> : <SkeletonCards count={6} height="4rem" label="포트폴리오를 불러오는 중" />)}
    {items && groups.map((group) => {
      const groupItems = items.filter((item) => groupOf(item) === group.id);
      if (!groupItems.length) return null;
      return <section key={group.id} className="portfolio-group" aria-labelledby={`portfolio-${group.id}`}>
        <h3 id={`portfolio-${group.id}`}>{group.label}<span className="todoist-count">{groupItems.length}</span></h3>
        <ul className="portfolio-cards">
          {groupItems.map((item) => {
            const Icon = icons[item.icon] ?? Layers;
            return <li key={item.id}>
              <a className="portfolio-card" href={`/portfolio?p=${encodeURIComponent(item.id)}`} onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                open(item.id);
              }}>
                <span className="portfolio-card-icon"><Icon size={20} aria-hidden="true" /></span>
                <strong>{item.label}</strong>
                <span className="portfolio-card-desc">{item.desc}</span>
                <span className="portfolio-file">{item.file}</span>
              </a>
            </li>;
          })}
        </ul>
      </section>;
    })}
  </div>;
}
