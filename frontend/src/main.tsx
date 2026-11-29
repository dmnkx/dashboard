import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Usage = { used: number; total: number };
type Service = 'postgresql' | 'proxy' | 'portainer';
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
const numbers = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat('ko-KR', { timeStyle: 'medium' });
const gib = (bytes: number) => `${numbers.format(bytes / 1024 ** 3)} GiB`;

function formatUptime(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours >= 24 ? `${Math.floor(hours / 24)}일 ${hours % 24}시간` : `${hours}시간 ${minutes}분`;
}

function Meter({ label, percent, detail }: { label: string; percent: number | null; detail?: string }) {
  return <article className="metric">
    <h3>{label}</h3>
    <p className="value">{percent === null ? '—' : <>{numbers.format(percent)}<span>%</span></>}</p>
    <progress aria-label={label} max={100} value={percent ?? undefined} />
    {detail && <p className="detail">{detail}</p>}
  </article>;
}

function Dashboard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [serviceHost, setServiceHost] = useState(window.location.hostname);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/config', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((config) => { if (config?.serviceHost) setServiceHost(config.serviceHost); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    async function load() {
      if (running) return;
      running = true;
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
        running = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    const interval = window.setInterval(load, 15_000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [refresh]);

  const responsive = snapshot ? Object.values(snapshot.services).filter(Boolean).length : null;
  const ratio = (usage?: Usage) => usage?.total ? 100 * usage.used / usage.total : null;
  const capacity = (usage?: Usage) => usage && `${gib(usage.used)} / ${gib(usage.total)}`;

  return <main>
    <header className="top">
      <div className="identity"><span className="mark" aria-hidden="true">M</span> MINIPC</div>
      <button type="button" onClick={() => setRefresh((value) => value + 1)} disabled={loading}>새로고침</button>
    </header>
    <div className="heading">
      <div><h1>서버 상태</h1><p className="update" role="status">
        {error ? (updated ? `갱신 실패 · 마지막 응답 ${clock.format(updated)}` : '서버 상태를 불러오지 못했습니다.')
          : updated ? `마지막 갱신 ${clock.format(updated)} · 15초 간격` : '서버 상태 확인 중'}
      </p></div>
      <div className="summary"><span className={`dot ${!error && responsive === 3 ? 'healthy' : ''}`} />
        {responsive === null ? '서비스 확인 중' : `${responsive} / 3 서비스 연결 가능`}
      </div>
    </div>
    <section aria-labelledby="resources">
      <h2 id="resources">시스템 리소스</h2>
      <div className="metrics">
        <Meter label="CPU" percent={snapshot?.cpu ?? null} />
        <Meter label="메모리" percent={ratio(snapshot?.memory)} detail={capacity(snapshot?.memory)} />
        <Meter label="디스크" percent={ratio(snapshot?.disk)} detail={capacity(snapshot?.disk)} />
        <article className="metric"><h3>가동 시간</h3><p className="value uptime">{snapshot ? formatUptime(snapshot.uptime) : '—'}</p></article>
      </div>
    </section>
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
            {'port' in service && <a href={`${service.scheme}://${serviceHost}:${service.port}/`} target="_blank" rel="noreferrer">관리 화면<span className="sr-only"> {service.name}</span></a>}
          </li>;
        })}
      </ul>
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Dashboard />);
