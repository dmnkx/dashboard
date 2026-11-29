import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Usage = { used: number; total: number };
type Service = 'postgresql' | 'proxy' | 'portainer';
type AdminUrls = Partial<Record<Exclude<Service, 'postgresql'>, string | null>>;
type Snapshot = {
  cpu: number | null;
  memory: Usage;
  disk: Usage;
  uptime: number;
  services: Record<Service, boolean>;
};

const serviceList = [
  { id: 'postgresql', name: 'PostgreSQL', role: '데이터베이스' },
  { id: 'proxy', name: 'Nginx Proxy Manager', role: '리버스 프록시', scheme: 'http', port: 81 },
  { id: 'portainer', name: 'Portainer', role: '컨테이너 관리', scheme: 'https', port: 9443 },
] as const;
const refreshSeconds = 5;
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

function Dashboard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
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

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
        const response = await fetch('/api/status', { signal, cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const next: Snapshot = await response.json();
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
  }, [refresh]);

  const requestRefresh = () => setRefresh((value) => value + 1);
  const responsive = snapshot ? Object.values(snapshot.services).filter(Boolean).length : null;
  const ratio = (usage?: Usage) => usage?.total ? 100 * usage.used / usage.total : null;
  const capacity = (usage?: Usage) => usage && `${gib(usage.used)} / ${gib(usage.total)}`;

  return <main>
    <header className="top">
      <div className="identity"><span className="mark" aria-hidden="true">D</span> DMNKX</div>
      <dl className="top-metrics" aria-label="시스템 리소스">
        <Metric label="CPU" percent={snapshot?.cpu ?? null} />
        <Metric label="메모리" percent={ratio(snapshot?.memory)} detail={capacity(snapshot?.memory)} />
        <Metric label="디스크" percent={ratio(snapshot?.disk)} detail={capacity(snapshot?.disk)} />
      </dl>
      <button className="refresh-button" type="button" onClick={requestRefresh} disabled={loading}>
        {loading ? '갱신 중' : '새로고침'}
        <span className="refresh-track" aria-hidden="true">
          {loading ? <span className="refresh-fill refresh-full" /> : (
            <span key={refresh} className="refresh-fill refresh-countdown"
              style={{ animationDuration: `${refreshSeconds}s` }} onAnimationEnd={requestRefresh} />
          )}
        </span>
      </button>
    </header>
    <div className="heading">
      <div><h1>서버 상태</h1><p className="update" role="status">
        {error ? (updated ? `갱신 실패 · 마지막 응답 ${clock.format(updated)}` : '서버 상태를 불러오지 못했습니다.')
          : updated ? `마지막 갱신 ${clock.format(updated)} · 자동 갱신 ${refreshSeconds}초` : '서버 상태 확인 중'}
      </p></div>
      <div className="summary"><span className={`dot ${!error && responsive === 3 ? 'healthy' : ''}`} />
        {responsive === null ? '서비스 확인 중' : `${responsive} / 3 서비스 연결 가능`}
      </div>
    </div>
    <p className="uptime">가동 시간 <strong>{snapshot ? formatUptime(snapshot.uptime) : '—'}</strong></p>
    <section aria-labelledby="services">
      <h2 id="services">서비스</h2>
      <ul className="services">
        {serviceList.map((service) => {
          const reachable = snapshot?.services[service.id];
          return <li key={service.id}>
            <div className="service-name"><strong>{service.name}</strong><span>{service.role}</span></div>
            <span className={`connection ${reachable === true ? 'connected' : reachable === false ? 'offline' : ''}`}>
              <span className="dot" />{reachable === undefined ? '확인 중' : reachable ? '연결 가능' : '연결 실패'}
            </span>
            {'port' in service && <a href={adminUrls[service.id] ?? `${service.scheme}://${serviceHost}:${service.port}/`} target="_blank" rel="noreferrer">관리 화면<span className="sr-only"> {service.name}</span></a>}
          </li>;
        })}
      </ul>
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Dashboard />);
