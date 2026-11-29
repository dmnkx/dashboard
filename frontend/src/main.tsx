import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight, Cpu, Database, HardDrive, RefreshCw, Server, ShieldCheck, TerminalSquare, Timer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import './shadcn.css';
import './style.css';

type Usage = { used: number; total: number };
type Service = 'postgresql' | 'proxy' | 'portainer';
type AdminUrls = Partial<Record<Exclude<Service, 'postgresql'>, string | null>>;
type Metrics = {
  cpu: number | null;
  memory: Usage;
  disk: Usage;
};
type ServerStatus = {
  uptime: number;
  services: Record<Service, boolean>;
};

const serviceList = [
  { id: 'postgresql', name: 'PostgreSQL', role: '데이터베이스' },
  { id: 'proxy', name: 'Nginx Proxy Manager', role: '리버스 프록시', scheme: 'http', port: 81 },
  { id: 'portainer', name: 'Portainer', role: '컨테이너 관리', scheme: 'https', port: 9443 },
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
  const Icon = label === 'CPU' ? Cpu : label === '메모리' ? Server : HardDrive;
  return <div className="top-metric" title={detail}>
    <Icon size={14} aria-hidden="true" /><dt>{label}</dt>
    <dd>{percent === null ? '—' : percentages.format(percent / 100)}</dd>
  </div>;
}

function useRefresh<T>(endpoint: string) {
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
  }, [endpoint, refresh]);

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

function Dashboard() {
  const metrics = useRefresh<Metrics>('/api/metrics');
  const status = useRefresh<ServerStatus>('/api/services');
  const [adminUrls, setAdminUrls] = useState<AdminUrls>({});
  const [serviceHost, setServiceHost] = useState(window.location.hostname);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/config', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((config) => {
        if (config?.serviceHost) setServiceHost(config.serviceHost);
        if (config?.adminUrls) setAdminUrls(config.adminUrls);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const responsive = status.snapshot ? Object.values(status.snapshot.services).filter(Boolean).length : null;
  const ratio = (usage?: Usage) => usage?.total ? 100 * usage.used / usage.total : null;
  const capacity = (usage?: Usage) => usage && `${gib(usage.used)} / ${gib(usage.total)}`;

  return <main>
    <header className="top">
      <div className="identity"><span className="mark" aria-hidden="true">D</span><span>DMNKX</span><Badge variant="outline">SERVER</Badge></div>
      <dl className="top-metrics" aria-label="시스템 리소스">
        <Metric label="CPU" percent={metrics.snapshot?.cpu ?? null} />
        <Metric label="메모리" percent={ratio(metrics.snapshot?.memory)} detail={capacity(metrics.snapshot?.memory)} />
        <Metric label="디스크" percent={ratio(metrics.snapshot?.disk)} detail={capacity(metrics.snapshot?.disk)} />
      </dl>
      {metrics.error && <span className="resource-error" role="status">리소스 갱신 실패</span>}
      <RefreshButton label="리소스 새로고침" seconds={metricsRefreshSeconds} cycle={metrics} />
    </header>
    <div className="heading">
      <div><p className="eyebrow"><span className="live-indicator" /> LIVE SYSTEM OVERVIEW</p><h1>서버 상태</h1><p className="update" role="status">
        {status.error ? (status.updated ? `갱신 실패 · 마지막 응답 ${clock.format(status.updated)}` : '서버 상태를 불러오지 못했습니다.')
          : status.updated ? `마지막 갱신 ${clock.format(status.updated)} · 자동 갱신 1분` : '서버 상태 확인 중'}
      </p></div>
      <div className="status-actions">
        <Badge className="summary" variant="outline"><span className={`dot ${!status.error && responsive === serviceList.length ? 'healthy' : ''}`} />
          {responsive === null ? '서비스 확인 중' : `${responsive} / ${serviceList.length} 서비스 연결 가능`}
        </Badge>
        <RefreshButton label="서버 상태 새로고침" seconds={statusRefreshSeconds} cycle={status} />
      </div>
    </div>
    <Card className="uptime-card" size="sm"><CardContent className="uptime-content"><Timer size={16} aria-hidden="true"/><span>연속 가동 시간</span><strong>{status.snapshot ? formatUptime(status.snapshot.uptime) : '—'}</strong></CardContent></Card>
    <section aria-labelledby="services">
      <h2 id="services">서비스</h2>
      <div className="service-grid">
        {serviceList.map((service) => {
          const reachable = status.snapshot?.services[service.id];
          const Icon = service.id === 'postgresql' ? Database : service.id === 'proxy' ? ShieldCheck : TerminalSquare;
          return <Card key={service.id} className="service-card" size="sm">
            <CardHeader className="service-card-header"><span className="service-icon"><Icon size={19} aria-hidden="true" /></span>
              <Badge variant="outline" className={`connection ${reachable === true ? 'connected' : reachable === false ? 'offline' : ''}`}><span className={`dot ${reachable === true ? 'healthy' : ''}`} />{reachable === undefined ? '확인 중' : reachable ? '정상' : '오프라인'}</Badge>
            </CardHeader>
            <CardContent className="service-card-content"><CardTitle>{service.name}</CardTitle><p>{service.role}</p>
              {'port' in service && <Button variant="outline" size="sm" className="service-link" render={<a href={adminUrls[service.id] ?? `${service.scheme}://${serviceHost}:${service.port}/`} target="_blank" rel="noreferrer" />}>관리 화면<ArrowUpRight size={14} /></Button>}
            </CardContent>
          </Card>;
        })}
      </div>
    </section>
    <section aria-labelledby="repository">
      <h2 id="repository">저장소</h2>
      <Card className="repository-card ring-0" size="sm"><CardContent className="repository-content"><div className="service-icon">GH</div>
        <div className="repository-name"><CardTitle>GitHub</CardTitle><p>dmnkx/dashboard</p></div>
        <Button variant="outline" size="sm" render={<a href="https://github.com/dmnkx/dashboard" target="_blank" rel="noreferrer" />}>저장소 열기<ArrowUpRight size={14} /></Button>
      </CardContent></Card>
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Dashboard />);
