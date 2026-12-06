import { useEffect, useState } from 'react';
import { SkeletonCards } from './Skeleton';

type Point = { t: number; cpu: number; memory: number; disk: number };
type ServiceUptime = { name: string; checks: number; up: number; uptime: number | null; lastFailure: number | null };
type History = {
  available: boolean; range?: string; points?: Point[]; services?: ServiceUptime[]; since?: number | null;
  samples?: number; bucketSeconds?: number;
};

const ranges = [['24h', '24시간'], ['7d', '7일'], ['30d', '30일']] as const;
type RangeKey = (typeof ranges)[number][0];
const metrics = [['cpu', 'CPU'], ['memory', '메모리'], ['disk', '디스크']] as const;

const stamp = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const dateOnly = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric' });

function Chart({ label, values, times, bucket }: { label: string; values: number[]; times: number[]; bucket: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (values.length < 2) return <figure className="history-chart"><figcaption>{label}</figcaption><p className="history-empty">데이터를 모으는 중입니다.</p></figure>;
  const width = 300, height = 90;
  const x = (index: number) => (index / (values.length - 1)) * width;
  const y = (value: number) => height - (Math.min(100, Math.max(0, value)) / 100) * height;
  // 수집이 끊긴 구간(기본 간격의 3배 이상)은 선을 이어 그리지 않습니다.
  const segments: string[][] = [[]];
  values.forEach((value, index) => {
    if (index > 0 && times[index] - times[index - 1] > bucket * 3) segments.push([]);
    segments[segments.length - 1].push(`${x(index).toFixed(1)},${y(value).toFixed(1)}`);
  });
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const shown = hover ?? values.length - 1;
  return <figure className="history-chart">
    <figcaption>
      <strong>{label}</strong>
      <span>{hover === null ? '현재' : stamp.format(new Date(times[shown] * 1000))} <b>{values[shown].toFixed(1)}%</b></span>
    </figcaption>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img"
      aria-label={`${label} 사용률 추세: 평균 ${average.toFixed(1)}%, 최저 ${Math.min(...values).toFixed(1)}%, 최고 ${Math.max(...values).toFixed(1)}%`}
      onMouseLeave={() => setHover(null)}
      onMouseMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        setHover(Math.round(((event.clientX - box.left) / box.width) * (values.length - 1)));
      }}>
      {[25, 50, 75].map((line) => <line key={line} className="history-grid" x1="0" x2={width} y1={y(line)} y2={y(line)} vectorEffect="non-scaling-stroke" />)}
      {segments.map((segment, index) => <polyline key={index} className="history-line" points={segment.join(' ')} fill="none" vectorEffect="non-scaling-stroke" />)}
      {hover !== null && <line className="history-cursor" x1={x(shown)} x2={x(shown)} y1="0" y2={height} vectorEffect="non-scaling-stroke" />}
    </svg>
    <small>평균 {average.toFixed(1)}% · 최저 {Math.min(...values).toFixed(1)}% · 최고 {Math.max(...values).toFixed(1)}%</small>
  </figure>;
}

export function HistoryPanel({ serviceNames }: { serviceNames: Record<string, string> }) {
  const [range, setRange] = useState<RangeKey>('24h');
  const [history, setHistory] = useState<History | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch(`/api/history?range=${range}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('history'))))
      .then((body: History) => { setHistory(body); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [range]);

  const points = history?.points ?? [];
  const times = points.map((point) => point.t);
  return <section className="history" aria-labelledby="history-title">
    <div className="history-head">
      <h3 id="history-title">서버 추세 · 가동률</h3>
      <div className="history-ranges" role="group" aria-label="조회 기간">
        {ranges.map(([key, label]) => <button key={key} type="button" aria-pressed={range === key}
          className={range === key ? 'history-range history-range-active' : 'history-range'} onClick={() => setRange(key)}>{label}</button>)}
      </div>
    </div>
    {!history && !failed && <SkeletonCards count={3} height="5.5rem" label="이력을 불러오는 중" />}
    {failed && <p className="update resource-error" role="status">이력을 불러오지 못했습니다.</p>}
    {history && !history.available && <p className="history-empty">기록 저장소(PostgreSQL)에 연결할 수 없어 이력을 보여 줄 수 없습니다.</p>}
    {history?.available && <>
      <div className="history-charts">
        {metrics.map(([key, label]) => <Chart key={key} label={label} values={points.map((point) => point[key])}
          times={times} bucket={history.bucketSeconds ?? 300} />)}
      </div>
      <table className="history-uptime">
        <caption>서비스 가동률 (최근 {ranges.find(([key]) => key === range)?.[1]})</caption>
        <thead><tr><th>서비스</th><th>가동률</th><th>점검 횟수</th><th>마지막 실패</th></tr></thead>
        <tbody>
          {(history.services ?? []).map((service) => <tr key={service.name}>
            <td>{serviceNames[service.name] ?? service.name}</td>
            <td>{service.uptime === null ? '—' : `${service.uptime.toFixed(2)}%`}</td>
            <td>{service.checks.toLocaleString('ko-KR')}</td>
            <td>{service.lastFailure ? stamp.format(new Date(service.lastFailure * 1000)) : '없음'}</td>
          </tr>)}
        </tbody>
      </table>
      <p className="market-note">
        서버가 1분마다 CPU·메모리·디스크 사용률과 서비스 연결 여부를 PostgreSQL에 기록하고, 30일이 지난 기록은 지웁니다.
        {history.since ? ` 기록 시작 ${dateOnly.format(new Date(history.since * 1000))}, 누적 ${history.samples?.toLocaleString('ko-KR')}건.` : ''}
        {' '}선 위에 마우스를 올리면 시각별 값이 보입니다. 기간이 길수록 여러 점을 평균해 그립니다.
      </p>
    </>}
  </section>;
}
