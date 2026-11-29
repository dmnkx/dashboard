import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight, Gauge, House, RefreshCw, Terminal, type LucideIcon } from 'lucide-react';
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

function RefreshButton({ label, seconds, cycle }: {
  label: string;
  seconds: number;
  cycle: ReturnType<typeof useRefresh<unknown>>;
}) {
  return <Button className="refresh-button" variant="outline" type="button" onClick={cycle.requestRefresh}
    disabled={cycle.loading} aria-label={label}>
    <RefreshCw size={14} aria-hidden="true" />{cycle.loading ? '갱신 중' : label}
    <span className="refresh-track" aria-hidden="true">
      {cycle.loading ? <span className="refresh-fill" /> : (
        <span key={cycle.refresh} className="refresh-fill refresh-countdown"
          style={{ animationDuration: `${seconds}s` }} onAnimationEnd={cycle.requestRefresh} />
      )}
    </span>
  </Button>;
}

function Brand() {
  return <a className="dashboard-brand" href="/">
    <span className="mark" aria-hidden="true">D</span><span>DMNKX</span>
  </a>;
}

type PageProps = { admin: AdminSession | null; identity: ReactNode };
type HomeMenuItem = { href: string; label: string; icon: LucideIcon; current?: boolean; external?: boolean };

function HomePage({ admin, identity }: PageProps) {
  const metrics = useRefresh<Metrics>('/api/metrics');
  const ratio = (usage?: Usage) => usage?.total ? 100 * usage.used / usage.total : null;
  const capacity = (usage?: Usage) => usage && `${gib(usage.used)} / ${gib(usage.total)}`;
  const cockpitUrl = admin?.adminUrls.cockpit;
  const menu: HomeMenuItem[] = [
    { href: '/', label: '홈', icon: House, current: true },
    { href: '/status', label: '서버 상태', icon: Gauge },
    ...(cockpitUrl ? [{ href: cockpitUrl, label: 'Cockpit 관리 화면', icon: Terminal, external: true }] : []),
  ];

  return <div className="home-shell">
    <header className="home-header">{identity}</header>
    <nav className="home-nav" aria-labelledby="home-nav-heading">
      <h2 className="home-nav-heading" id="home-nav-heading">기능 메뉴</h2>
      {menu.map(({ href, label, icon: Icon, current, external }) => (
        <a className="home-menu-link" href={href} key={label} aria-current={current ? 'page' : undefined}
          target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}>
          <Icon size={16} aria-hidden="true" />
          <span>{label}</span>
          {external && <ArrowUpRight className="home-menu-external" size={13} aria-hidden="true" />}
        </a>
      ))}
    </nav>
    <main className="home-workspace">
      <div className="home-view-bar">
        <h1 className="home-view-title"><House size={15} aria-hidden="true" />홈</h1>
      </div>
      <div className="home-content">
        <section className="repository-section" aria-labelledby="repository-title">
          <h2 id="repository-title">GitHub 저장소</h2>
          <a className="dashboard-link" href="https://github.com/dmnkx/dashboard" target="_blank" rel="noreferrer">
            dmnkx/dashboard<ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </section>
      </div>
    </main>
    <footer className="home-status-bar" aria-label="시스템 리소스 상태">
      <dl className="top-metrics" aria-label="시스템 리소스">
        <Metric label="CPU" percent={metrics.snapshot?.cpu ?? null} />
        <Metric label="메모리" percent={ratio(metrics.snapshot?.memory)} detail={capacity(metrics.snapshot?.memory)} />
        <Metric label="디스크" percent={ratio(metrics.snapshot?.disk)} detail={capacity(metrics.snapshot?.disk)} />
      </dl>
      {metrics.error && <span className="resource-error" role="status">리소스 갱신 실패</span>}
      <RefreshButton label="리소스 새로고침" seconds={metricsRefreshSeconds} cycle={metrics} />
    </footer>
  </div>;
}

function StatusPage({ admin, identity }: PageProps) {
  const status = useRefresh<ServerStatus>('/api/services', Boolean(admin));

  return <main>
    <header className="top">
      {identity}
      {admin && <dl className="top-metrics" aria-label="서버 공인 IP">
        <div className="top-metric public-ip">
          <dt>공인 IP</dt>
          <dd>{status.snapshot?.publicIp ?? '—'}</dd>
        </div>
      </dl>}
    </header>
    <div className="heading">
      <div className="status-overview"><h1>서버 상태</h1><p className={status.error ? 'update resource-error' : 'update'} role="status">
        {status.error ? (status.updated ? `갱신 실패 · 마지막 응답 ${clock.format(status.updated)}` : '서버 상태를 불러오지 못했습니다.')
          : status.snapshot ? `가동 ${formatUptime(status.snapshot.uptime)}` : '서버 상태 확인 중'}
      </p></div>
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
  </main>;
}

const isStatusPage = window.location.pathname.replace(/\/$/, '') === '/status';
if (isStatusPage) document.title = '서버 상태 · DMNKX';

function App() {
  const [admin, setAdmin] = useState<AdminSession | null>(null);
  const [authenticating, setAuthenticating] = useState(true);
  const [authError, setAuthError] = useState('');
  const [code, setCode] = useState('');
  const otpDialog = useRef<HTMLDialogElement>(null);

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

  const identity = (
    <div className="identity">
      <Brand />
      <Button type="button" variant="outline" size="sm" disabled={authenticating}
        aria-label={admin ? '관리자 로그아웃' : 'OTP 관리자 인증'}
        onClick={admin ? endAdminSession : () => otpDialog.current?.showModal()}>
        {admin ? '로그아웃' : 'OTP'}
      </Button>
    </div>
  );

  return <>
    {isStatusPage ? <StatusPage admin={admin} identity={identity} /> : <HomePage admin={admin} identity={identity} />}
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
