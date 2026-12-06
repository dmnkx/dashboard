import type { MouseEvent } from 'react';
import { ArrowUpRight, BriefcaseBusiness, Gauge, GitFork, Mail, Network, TrendingUp, UserRound } from 'lucide-react';

type Card = { path: string; name: string; summary: string; stack?: string };
type Navigate = (event: MouseEvent<HTMLAnchorElement>, path: string) => void;

function Cards({ items, navigate }: { items: Card[]; navigate: Navigate }) {
  return <ul className="welcome-cards">
    {items.map((item) => <li key={item.path}>
      <a href={item.path} onClick={(event) => navigate(event, item.path)}>
        <strong>{item.name}</strong>
        <span>{item.summary}</span>
        {item.stack && <small>{item.stack}</small>}
      </a>
    </li>)}
  </ul>;
}

export function WelcomePanel({ navigate, projects, tools }: { navigate: Navigate; projects: Card[]; tools: Card[] }) {
  return <div className="vsc-welcome">
    <header>
      <h2 className="vsc-welcome-title">DMNKX</h2>
      <p className="vsc-welcome-subtitle">만들고, 직접 운영하는 개인 프로젝트 모음</p>
      <p className="welcome-lead">모바일 앱 개발자입니다. 앱 개발부터 CI/CD·AWS 운영, AI 자동화까지 직접 합니다.
        <a href="/about" onClick={(event) => navigate(event, '/about')}> 이력 보기</a></p>
    </header>

    <section aria-labelledby="welcome-contact">
      <h3 id="welcome-contact">연락처</h3>
      <ul className="vsc-welcome-links">
        <li><a href="mailto:duefate@gmail.com"><Mail size={18} aria-hidden="true" />duefate@gmail.com</a></li>
        <li><a href="https://github.com/dmnkx" target="_blank" rel="noreferrer">
          <GitFork size={18} aria-hidden="true" />github.com/dmnkx<ArrowUpRight size={13} aria-hidden="true" /></a></li>
      </ul>
    </section>

    <section aria-labelledby="welcome-site">
      <h3 id="welcome-site">이 사이트는</h3>
      <p className="welcome-lead">
        Intel N100 미니 PC(16GB · 1TB) 한 대에서 Docker로 직접 운영합니다. 대시보드 소스와 서버 설정은 모두 git으로 관리하고,
        비밀값은 별도의 비밀 저장소에서 주입합니다. 방문자에게는 공개 화면만 보이고, 할 일 같은 업무 기능은 OTP로 인증한 관리자에게만 열립니다.
      </p>
      <p><a href="/ops" onClick={(event) => navigate(event, '/ops')}>운영 구조 보기</a></p>
    </section>

    <section aria-labelledby="welcome-projects">
      <h3 id="welcome-projects">만든 앱</h3>
      <Cards items={projects} navigate={navigate} />
    </section>

    <section aria-labelledby="welcome-tools">
      <h3 id="welcome-tools">만든 도구 (Homebrew로 설치)</h3>
      <Cards items={tools} navigate={navigate} />
    </section>

    <section aria-labelledby="welcome-more">
      <h3 id="welcome-more">더 둘러보기</h3>
      <ul className="vsc-welcome-links">
        <li><a href="/about" onClick={(event) => navigate(event, '/about')}><UserRound size={18} aria-hidden="true" />이력</a></li>
        <li><a href="/portfolio" onClick={(event) => navigate(event, '/portfolio')}><BriefcaseBusiness size={18} aria-hidden="true" />포트폴리오</a></li>
        <li><a href="/market" onClick={(event) => navigate(event, '/market')}><TrendingUp size={18} aria-hidden="true" />시장 지표</a></li>
        <li><a href="/status" onClick={(event) => navigate(event, '/status')}><Gauge size={18} aria-hidden="true" />서버 상태</a></li>
        <li><a href="/ops" onClick={(event) => navigate(event, '/ops')}><Network size={18} aria-hidden="true" />운영 구조</a></li>
        <li><a href="/github" onClick={(event) => navigate(event, '/github')}><GitFork size={18} aria-hidden="true" />GitHub 프로필</a></li>
        <li><a href="https://github.com/dmnkx/dashboard" target="_blank" rel="noreferrer">
          dmnkx/dashboard 소스<ArrowUpRight size={13} aria-hidden="true" /></a></li>
      </ul>
    </section>
  </div>;
}
