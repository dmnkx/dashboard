import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight, ChevronDown, Gauge, GitBranch, GitFork, House, RefreshCw, Search, Server, ShieldCheck, Terminal,
  type LucideIcon,
} from 'lucide-react';
import { GitHubPanel } from './GitHubPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import './shadcn.css';
import './style.css';

type Usage = { used: number; total: number };
type Service = 'postgresql' | 'proxy' | 'portainer';
type AdminUrls = Partial<Record<Exclude<Service, 'postgresql'>, string | null>>;
type AdminSession = {
  expiresIn: number;
  serviceHost: string | null;
  adminUrls: AdminUrls & { cockpit?: string | null };
};
type Metrics = {
  cpu: number | null;
  memory: Usage;
  disk: Usage;
};
type ServerStatus = {
  publicIp?: string | null;
  uptime: number;
  services: Record<Service, boolean>;
};

const serviceList = [
  { id: 'postgresql', name: 'PostgreSQL' },
  { id: 'proxy', name: 'Nginx Proxy Manager', scheme: 'http', port: 81 },
  { id: 'portainer', name: 'Portainer', scheme: 'https', port: 9443 },
] as const;
const metricsRefreshSeconds = 5;
const statusRefreshSeconds = 60;
const numbers = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const percentages = new Intl.NumberFormat('ko-KR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat('ko-KR', { timeStyle: 'medium' });
const gib = (bytes: number) => `${numbers.format(bytes / 1024 ** 3)} GiB`;

function formatUptime(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours >= 24 ? `${Math.floor(hours / 24)}일 ${hours % 24}시간` : `${hours}시간 ${minutes}분`;
}

function Metric({ label, percent, detail }: { label: string; percent: number | null; detail?: string }) {
  return <div className="top-metric" title={detail}>
    <dt>{label}</dt>
    <dd>{percent === null ? '—' : percentages.format(percent / 100)}</dd>
  </div>;
}

function useRefresh<T>(endpoint: string, authenticated = false) {
  const [snapshot, setSnapshot] = useState<T | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
        const response = await fetch(endpoint, { signal, cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const next: T = await response.json();
        if (controller.signal.aborted) return;
        setSnapshot(next);
        setUpdated(new Date());
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, refresh, authenticated]);

  const requestRefresh = () => setRefresh((value) => value + 1);
  return { snapshot, updated, error, loading, refresh, requestRefresh };
}

function RefreshButton({ label, seconds, cycle, circular = false }: {
  label: string;
  seconds: number;
  cycle: ReturnType<typeof useRefresh<unknown>>;
  circular?: boolean;
}) {
  return <Button className={circular ? 'refresh-button refresh-button-circle' : 'refresh-button'}
    variant="outline" size={circular ? 'icon' : 'default'} type="button" onClick={cycle.requestRefresh}
    disabled={cycle.loading} aria-label={label} aria-busy={cycle.loading} title={circular ? label : undefined}>
    <RefreshCw size={14} aria-hidden="true" />
    {circular ? (
      <svg className="refresh-ring" viewBox="0 0 32 32" aria-hidden="true">
        <circle className="refresh-ring-track" cx="16" cy="16" r="13" />
        <circle key={cycle.refresh} cx="16" cy="16" r="13" pathLength={1}
          className={cycle.loading ? 'refresh-ring-fill' : 'refresh-ring-fill refresh-ring-countdown'}
          style={{ animationDuration: `${seconds}s` }} onAnimationEnd={cycle.requestRefresh} />
      </svg>
    ) : <>
      {cycle.loading ? '갱신 중' : label}
      <span className="refresh-track" aria-hidden="true">
        {cycle.loading ? <span className="refresh-fill" /> : (
          <span key={cycle.refresh} className="refresh-fill refresh-countdown"
            style={{ animationDuration: `${seconds}s` }} onAnimationEnd={cycle.requestRefresh} />
        )}
      </span>
    </>}
  </Button>;
}

const dashboardViews = {
  '/': { label: '홈', icon: House },
  '/status': { label: '서버 상태', icon: Gauge },
  '/github': { label: 'GitHub', icon: GitFork },
};
type DashboardPath = keyof typeof dashboardViews;
type Navigate = (event: MouseEvent<HTMLAnchorElement>, path: DashboardPath) => void;

function Brand({ navigate }: { navigate: Navigate }) {
  return <a className="dashboard-brand" href="/" onClick={(event) => navigate(event, '/')}>
    <span className="mark" aria-hidden="true">D</span><span>DMNKX</span>
  </a>;
}

type DashboardMenuItem = { label: string; icon: LucideIcon } & (
  { path: DashboardPath; href?: never } | { path?: never; href: string }
);

function ViewLink({ destination, current, navigate, className, children }: {
  destination: DashboardPath;
  current: DashboardPath;
  navigate: Navigate;
  className: string;
  children: ReactNode;
}) {
  return <a className={className} href={destination} aria-current={destination === current ? 'page' : undefined}
    onClick={(event) => navigate(event, destination)}>{children}</a>;
}

function DashboardLayout({ admin, account, path, navigate }: {
  admin: AdminSession | null;
  account: ReactNode;
  path: DashboardPath;
  navigate: Navigate;
}) {
  const metrics = useRefresh<Metrics>('/api/metrics');
  const ratio = (usage?: Usage) => usage?.total ? 100 * usage.used / usage.total : null;
  const capacity = (usage?: Usage) => usage && `${gib(usage.used)} / ${gib(usage.total)}`;
  const cockpitUrl = admin?.adminUrls.cockpit;
  const paths = Object.keys(dashboardViews) as DashboardPath[];
  const externalMenu: DashboardMenuItem[] = cockpitUrl
    ? [{ href: cockpitUrl, label: 'Cockpit 관리 화면', icon: Terminal }] : [];
  const { icon: ViewIcon, label: viewLabel } = dashboardViews[path];

  return <div className="vsc-shell">
    <header className="vsc-titlebar">
      <Brand navigate={navigate} />
      <div className="vsc-command-center" aria-label="현재 화면">
        <Search size={16} aria-hidden="true" />
        <span>dmnkx — {viewLabel}</span>
      </div>
      <div className="vsc-titlebar-actions">{account}</div>
    </header>

    <nav className="vsc-activitybar" aria-label="액티비티 바">
      {paths.map((destination) => {
        const { icon: Icon, label } = dashboardViews[destination];
        return <ViewLink key={destination} destination={destination} current={path} navigate={navigate}
          className="vsc-activity-item"><Icon size={26} strokeWidth={1.5} aria-label={label} /></ViewLink>;
      })}
      {externalMenu.map(({ href, label, icon: Icon }) => (
        <a key={label} className="vsc-activity-item" href={href} target="_blank" rel="noreferrer" title={label}>
          <Icon size={26} strokeWidth={1.5} aria-label={label} />
        </a>
      ))}
    </nav>

    <aside className="vsc-sidebar" aria-labelledby="vsc-explorer-title">
      <h2 className="vsc-sidebar-title" id="vsc-explorer-title">탐색기</h2>
      <section className="vsc-tree-section">
        <h3 className="vsc-tree-heading"><ChevronDown size={18} aria-hidden="true" />DMNKX</h3>
        <ul className="vsc-tree">
          {paths.map((destination) => {
            const { icon: Icon, label } = dashboardViews[destination];
            return <li key={destination}>
              <ViewLink destination={destination} current={path} navigate={navigate} className="vsc-tree-item">
                <Icon size={18} aria-hidden="true" /><span>{label}</span>
              </ViewLink>
            </li>;
          })}
        </ul>
      </section>
      {externalMenu.length > 0 && <section className="vsc-tree-section">
        <h3 className="vsc-tree-heading"><ChevronDown size={18} aria-hidden="true" />원격 관리</h3>
        <ul className="vsc-tree">
          {externalMenu.map(({ href, label, icon: Icon }) => <li key={label}>
            <a className="vsc-tree-item" href={href} target="_blank" rel="noreferrer">
              <Icon size={18} aria-hidden="true" /><span>{label}</span>
              <ArrowUpRight className="vsc-tree-external" size={13} aria-hidden="true" />
            </a>
          </li>)}
        </ul>
      </section>}
    </aside>

    <main className="vsc-editor">
      <div className="vsc-tabs" aria-label="열린 화면">
        {paths.map((destination) => {
          const { icon: Icon, label } = dashboardViews[destination];
          return <ViewLink key={destination} destination={destination} current={path} navigate={navigate} className="vsc-tab">
            <Icon size={16} aria-hidden="true" /><span>{label}</span>
          </ViewLink>;
        })}
      </div>
      <div className="vsc-breadcrumb">
        <span>DMNKX</span><span aria-hidden="true">›</span>
        <h1 className="vsc-breadcrumb-current"><ViewIcon size={15} aria-hidden="true" />{viewLabel}</h1>
      </div>
      <div className="vsc-content">
        {path === '/status' && <StatusPanel admin={admin} />}
        {path === '/github' && <GitHubPanel />}
        {path === '/' && <WelcomePanel navigate={navigate} />}
      </div>
    </main>

    <footer className="vsc-statusbar" aria-label="시스템 리소스 상태">
      <span className="vsc-status-remote"><Server size={15} aria-hidden="true" />MINIPC</span>
      <a className="vsc-status-item" href="https://github.com/dmnkx/dashboard" target="_blank" rel="noreferrer">
        <GitBranch size={15} aria-hidden="true" />main
      </a>
      {admin && <span className="vsc-status-item"><ShieldCheck size={15} aria-hidden="true" />관리자</span>}
      <dl className="top-metrics" aria-label="시스템 리소스">
        <Metric label="CPU" percent={metrics.snapshot?.cpu ?? null} />
        <Metric label="메모리" percent={ratio(metrics.snapshot?.memory)} detail={capacity(metrics.snapshot?.memory)} />
        <Metric label="디스크" percent={ratio(metrics.snapshot?.disk)} detail={capacity(metrics.snapshot?.disk)} />
      </dl>
      {metrics.error && <span className="resource-error" role="status">리소스 갱신 실패</span>}
      <RefreshButton label="리소스 새로고침" seconds={metricsRefreshSeconds} cycle={metrics} circular />
    </footer>
  </div>;
}

function WelcomePanel({ navigate }: { navigate: Navigate }) {
  return <div className="vsc-welcome">
    <header>
      <h2 className="vsc-welcome-title">DMNKX</h2>
      <p className="vsc-welcome-subtitle">MINIPC 서버 대시보드</p>
    </header>
    <section aria-labelledby="welcome-start">
      <h3 id="welcome-start">시작</h3>
      <ul className="vsc-welcome-links">
        <li><a href="/status" onClick={(event) => navigate(event, '/status')}><Gauge size={18} aria-hidden="true" />서버 상태 열기</a></li>
        <li><a href="/github" onClick={(event) => navigate(event, '/github')}><GitFork size={18} aria-hidden="true" />GitHub 프로필 열기</a></li>
      </ul>
    </section>
    <section className="repository-section" aria-labelledby="repository-title">
      <h3 id="repository-title">GitHub 저장소</h3>
      <ul className="vsc-welcome-links">
        <li><a href="https://github.com/dmnkx/dashboard" target="_blank" rel="noreferrer">
          <GitBranch size={18} aria-hidden="true" />dmnkx/dashboard<ArrowUpRight size={13} aria-hidden="true" />
        </a></li>
      </ul>
    </section>
  </div>;
}

function StatusPanel({ admin }: { admin: AdminSession | null }) {
  const status = useRefresh<ServerStatus>('/api/services', Boolean(admin));

  return <>
    <div className="heading">
      <div className="status-overview">
        <p className={status.error ? 'update resource-error' : 'update'} role="status">
          {status.error ? (status.updated ? `갱신 실패 · 마지막 응답 ${clock.format(status.updated)}` : '서버 상태를 불러오지 못했습니다.')
            : status.snapshot ? `가동 ${formatUptime(status.snapshot.uptime)}` : '서버 상태 확인 중'}
        </p>
        {admin && <dl className="top-metrics" aria-label="서버 공인 IP">
          <div className="top-metric public-ip">
            <dt>공인 IP</dt>
            <dd>{status.snapshot?.publicIp ?? '—'}</dd>
          </div>
        </dl>}
      </div>
      <RefreshButton label="서버 상태 새로고침" seconds={statusRefreshSeconds} cycle={status} />
    </div>
    <ul className={admin ? 'services services-admin' : 'services'} aria-label="서비스 연결 상태">
      {serviceList.map((service) => {
        const reachable = status.snapshot?.services[service.id];
        return <li key={service.id}>
          <strong className="service-name">{service.name}</strong>
          <Badge variant="outline" className={`connection ${reachable === true ? 'connected' : reachable === false ? 'offline' : ''}`}>
            <span className="dot" aria-hidden="true" />{reachable === undefined ? '확인 중' : reachable ? '정상' : '오프라인'}
          </Badge>
          {admin && 'port' in service && (
            <a className="service-link" href={admin.adminUrls[service.id] ?? `${service.scheme}://${admin.serviceHost ?? window.location.hostname}:${service.port}/`}
              aria-label={`${service.name} 관리 화면`} target="_blank" rel="noreferrer">관리 화면</a>
          )}
        </li>;
      })}
    </ul>
  </>;
}

function readDashboardPath(): DashboardPath {
  const pathname = window.location.pathname.replace(/\/$/, '');
  return Object.hasOwn(dashboardViews, pathname) ? pathname as DashboardPath : '/';
}

function App() {
  const [path, setPath] = useState(readDashboardPath);
  const [admin, setAdmin] = useState<AdminSession | null>(null);
  const [authenticating, setAuthenticating] = useState(true);
  const [authError, setAuthError] = useState('');
  const [code, setCode] = useState('');
  const otpDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const onPopState = () => setPath(readDashboardPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title = path === '/' ? 'DMNKX' : `${dashboardViews[path].label} · DMNKX`;
  }, [path]);

  const navigate: Navigate = (event, destination) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (path === destination) return;
    window.history.pushState(null, '', destination);
    setPath(destination);
  };

  useEffect(() => {
    let controller: AbortController;
    function loadSession() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      fetch('/api/config', { signal: request.signal })
        .then((response) => response.ok ? response.json() : null)
        .then((session) => { if (!request.signal.aborted) setAdmin(session); })
        .catch(() => { if (!request.signal.aborted) setAdmin(null); })
        .finally(() => { if (!request.signal.aborted) setAuthenticating(false); });
    }
    function restoreSession(event: PageTransitionEvent) {
      if (!event.persisted) return;
      setAdmin(null);
      setAuthenticating(true);
      loadSession();
    }
    loadSession();
    window.addEventListener('pageshow', restoreSession);
    return () => {
      controller.abort();
      window.removeEventListener('pageshow', restoreSession);
    };
  }, []);

  useEffect(() => {
    if (!admin) return;
    const timer = window.setTimeout(() => setAdmin(null), admin.expiresIn * 1000);
    return () => window.clearTimeout(timer);
  }, [admin]);

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthenticating(true);
    setAuthError('');
    try {
      const response = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const result = await response.json();
      if (!response.ok) {
        setAuthError(typeof result.detail === 'string' ? result.detail : 'OTP 인증에 실패했습니다.');
        return;
      }
      setAdmin(result);
      otpDialog.current?.close();
    } catch {
      setAuthError('서버에 연결하지 못했습니다. 다시 시도하세요.');
    } finally {
      setAuthenticating(false);
    }
  }

  async function endAdminSession() {
    setAuthenticating(true);
    setAuthError('');
    try {
      const response = await fetch('/api/admin/session', { method: 'DELETE' });
      if (!response.ok) throw new Error();
      setAdmin(null);
    } catch {
      setAuthError('로그아웃에 실패했습니다. 다시 시도하세요.');
    } finally {
      setAuthenticating(false);
    }
  }

  const account = (
    <Button type="button" variant="outline" size="sm" disabled={authenticating}
      aria-label={admin ? '관리자 로그아웃' : 'OTP 관리자 인증'}
      onClick={admin ? endAdminSession : () => otpDialog.current?.showModal()}>
      {admin ? '로그아웃' : 'OTP'}
    </Button>
  );

  return <>
    <DashboardLayout admin={admin} account={account} path={path} navigate={navigate} />
    {admin && authError && <p className="resource-error" role="alert">{authError}</p>}
    <dialog ref={otpDialog} className="otp-dialog" aria-labelledby="otp-title"
      onClose={() => { setCode(''); setAuthError(''); }}>
      <form onSubmit={verifyOtp}>
        <h2 id="otp-title">관리자 인증</h2>
        <label htmlFor="otp-code">인증 앱의 6자리 코드</label>
        <input id="otp-code" type="text" inputMode="numeric" autoComplete="one-time-code"
          required pattern="[0-9]{6}" maxLength={6} value={code}
          onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ''))} />
        {authError && <p className="resource-error" role="alert">{authError}</p>}
        <div className="otp-actions">
          <Button type="button" variant="outline" onClick={() => otpDialog.current?.close()}>취소</Button>
          <Button type="submit" disabled={authenticating || code.length !== 6}>인증</Button>
        </div>
      </form>
    </dialog>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
