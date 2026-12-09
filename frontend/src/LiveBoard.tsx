import { useEffect, useRef, useState } from 'react';
import { Droplets, Expand, House, Minimize, Moon, Sun, Wind } from 'lucide-react';
import { readThemeMode, saveThemeMode, type ThemeMode } from './theme';

import { describeWeather, dustGrade, type WeatherSnapshot } from './WeatherPanel';
import type { NewsSnapshot } from './NewsPanel';
import type { TechSnapshot } from './TechNewsPanel';
import { Skeleton } from './Skeleton';
import { monthGrid, moonPhase, upcomingHolidays, zones } from './boardData';

type Rate = { value: number; change: number; changePercent: number; asOf: string; stale: boolean };
type Metrics = { cpu: number | null; memory: { used: number; total: number }; disk: { used: number; total: number } };

// 값을 주기적으로 다시 가져옵니다. 실패해도 마지막 값을 그대로 둬서 화면이 비지 않게 합니다.
function usePoll<T>(endpoint: string, seconds: number, pick: (body: any) => T | null = (body) => body) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    let controller = new AbortController();
    const load = () => {
      controller.abort();
      controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
      fetch(endpoint, { signal, cache: 'no-store' })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
        .then((body) => { const value = pickRef.current(body); if (value) { setData(value); setFailed(false); } })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    };
    load();
    const timer = window.setInterval(load, seconds * 1000);
    const visible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', visible);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [endpoint, seconds]);
  return { data, failed };
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

const weekday = new Intl.DateTimeFormat('ko-KR', { weekday: 'short' });
const percent = (used: number, total: number) => (total > 0 ? (used / total) * 100 : null);

function Meter({ label, value }: { label: string; value: number | null }) {
  const level = value === null ? '' : value >= 90 ? ' is-high' : value >= 70 ? ' is-warn' : '';
  return <div className="board-meter">
    <span>{label}</span>
    <span className="board-meter-track"><span className={`board-meter-fill${level}`} style={{ width: `${value ?? 0}%` }} /></span>
    <strong>{value === null ? '–' : `${value.toFixed(0)}%`}</strong>
  </div>;
}

function Card({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return <section className={`board-card ${className}`.trim()} aria-label={title}>
    <h2>{title}</h2>
    {children}
  </section>;
}

function sunTime(value?: string | null) {
  return value ? value.slice(11, 16) : '–';
}

function ago(seconds: number) {
  const diff = Math.max(0, Date.now() / 1000 - seconds);
  if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))}분 전`;
  if (diff < 86400) return `${Math.round(diff / 3600)}시간 전`;
  return `${Math.round(diff / 86400)}일 전`;
}

export function LiveBoard() {
  const now = useNow();
  const weather = usePoll<WeatherSnapshot>('/api/weather', 600, (body) => (body?.available ? body : null));
  const rate = usePoll<Rate>('/api/market', 3600, (body) => body?.usdkrw ?? null);
  const metrics = usePoll<Metrics>('/api/metrics', 5);
  const blogs = usePoll<TechSnapshot>('/api/tech?source=blogs', 600, (body) => (body?.items?.length ? body : null));
  const news = usePoll<NewsSnapshot>('/api/news', 600, (body) => (body?.items?.length ? body : null));
  const [mode, setMode] = useState<ThemeMode>(readThemeMode);
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));

  useEffect(() => { document.title = '대시보드 · DMNKX'; }, []);
  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  // 상시 표시용이라 화면이 꺼지지 않게 요청합니다. 지원하지 않거나 거절되면 조용히 넘어갑니다.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = () => { navigator.wakeLock?.request('screen').then((sentinel) => { lock = sentinel; }).catch(() => undefined); };
    request();
    const visible = () => { if (document.visibilityState === 'visible') request(); };
    document.addEventListener('visibilitychange', visible);
    return () => { document.removeEventListener('visibilitychange', visible); void lock?.release(); };
  }, []);

  const time = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const date = now.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
  const current = weather.data?.current;
  const days = weather.data?.days ?? [];
  const currentView = current ? describeWeather(current.code) : null;
  const arrow = rate.data ? (rate.data.change > 0 ? '▲' : rate.data.change < 0 ? '▼' : '') : '';
  const moon = moonPhase(now);
  const upcoming = upcomingHolidays(now, 5);
  const calendar = monthGrid(now);

  return <main className="board">
    <header className="board-head">
      <div>
        <p className="board-time" aria-label="현재 시각">{time}<span>{String(now.getSeconds()).padStart(2, '0')}</span></p>
        <p className="board-date">{date}{fullscreen && <span className="board-date-time" aria-label="현재 시각">{time}</span>}</p>
      </div>
      <div className="board-actions">
      <div className="board-head-meters" aria-label="서버">
        {metrics.data ? <>
          <Meter label="CPU" value={metrics.data.cpu} />
          <Meter label="메모리" value={percent(metrics.data.memory.used, metrics.data.memory.total)} />
          <Meter label="디스크" value={percent(metrics.data.disk.used, metrics.data.disk.total)} />
        </> : <div aria-hidden="true"><Skeleton height="4rem" /></div>}
        {metrics.failed && <p className="board-stale">연결 끊김</p>}
      </div>
      <a className="board-fullscreen board-home" href="/"><House aria-hidden="true" /><span>홈으로</span></a>
      <button type="button" className="board-fullscreen" aria-label={mode === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
        onClick={() => { const next: ThemeMode = mode === 'dark' ? 'light' : 'dark'; saveThemeMode(next); setMode(next); }}>
        {mode === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      </button>
      <button type="button" className="board-fullscreen" aria-label={fullscreen ? '전체 화면 종료' : '전체 화면'}
        onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); }}>
        {fullscreen ? <Minimize aria-hidden="true" /> : <Expand aria-hidden="true" />}
      </button>
      </div>
    </header>

    <Card title={`${weather.data?.city ?? '서울'} 날씨`} className="board-weather">
      {!current && <div aria-hidden="true"><Skeleton height="5rem" /></div>}
      {current && currentView && <div className="board-weather-now">
        <div className="board-weather-main">
          <currentView.icon aria-hidden="true" className="board-weather-icon" />
          <div>
            <p className="board-temp">{Math.round(current.temp)}°</p>
            <p className="board-sub">{currentView.label} · 체감 {Math.round(current.feels)}°</p>
          </div>
        </div>
        <ul className="board-facts">
          <li><Droplets aria-hidden="true" />습도 {Math.round(current.humidity)}%</li>
          <li><Wind aria-hidden="true" />바람 {current.wind.toFixed(1)}m/s</li>
          <li>미세먼지 {current.pm10 === null ? '–' : `${Math.round(current.pm10)} · ${dustGrade(current.pm10, 'pm10')}`}</li>
          <li>초미세 {current.pm25 === null ? '–' : `${Math.round(current.pm25)} · ${dustGrade(current.pm25, 'pm25')}`}</li>
        </ul>
      </div>}
      {weather.data?.stale && <p className="board-stale">갱신 지연</p>}
    </Card>

    <Card title="7일 예보" className="board-days">
      <ul>
        {days.length === 0 && Array.from({ length: 7 }, (_, index) => <li key={index} aria-hidden="true"><Skeleton height="6rem" /></li>)}
        {days.map((day, index) => {
          const date = new Date(`${day.date}T00:00:00`);
          const am = describeWeather(day.am?.code ?? null);
          const pm = describeWeather(day.pm?.code ?? null);
          return <li key={day.date} className={index === 0 ? 'is-today' : undefined}>
            <strong className={[0, 6].includes(date.getDay()) ? 'is-weekend' : undefined}>{index === 0 ? '오늘' : weekday.format(date)}</strong>
            <span className="board-day-icons"><am.icon aria-label={`오전 ${am.label}`} /><pm.icon aria-label={`오후 ${pm.label}`} /></span>
            <span className="board-range"><b>{Math.round(day.max)}°</b> {Math.round(day.min)}°</span>
            <span className="board-pop">{Math.max(day.am?.pop ?? 0, day.pm?.pop ?? 0)}%</span>
          </li>;
        })}
      </ul>
    </Card>

    <Card title="해와 달" className="board-sun">
      <ul>
        <li><span>일출</span><strong>{sunTime(days[0]?.sunrise)}</strong></li>
        <li><span>일몰</span><strong>{sunTime(days[0]?.sunset)}</strong></li>
        <li><span>달</span><strong><span className="moon-emoji" aria-hidden="true">{moon.emoji} </span>{moon.name} · {moon.illumination}%</strong></li>
      </ul>
    </Card>

    <Card title={`달력 · ${calendar.year}년 ${calendar.month}월`} className="board-holiday">
      <div className="board-holiday-body">
        <table className="board-calendar" aria-label={`${calendar.year}년 ${calendar.month}월 달력`}>
          <caption className="visually-hidden">{calendar.year}년 {calendar.month}월</caption>
          <thead><tr>{['일', '월', '화', '수', '목', '금', '토'].map((name, index) => <th key={name} scope="col" className={index === 0 ? 'is-sun' : index === 6 ? 'is-sat' : undefined}>{name}</th>)}</tr></thead>
          <tbody>{Array.from({ length: Math.ceil(calendar.cells.length / 7) }, (_, row) => <tr key={row}>
            {Array.from({ length: 7 }, (_, column) => {
              const cell = calendar.cells[row * 7 + column];
              if (!cell) return <td key={column} />;
              const kind = cell.holiday || cell.weekday === 0 ? 'is-sun' : cell.weekday === 6 ? 'is-sat' : '';
              return <td key={column} className={`${kind} ${cell.today ? 'is-today' : ''} ${cell.holiday ? 'is-holiday' : ''}`.trim()}
                title={cell.holiday ?? undefined}>{cell.day}</td>;
            })}
          </tr>)}</tbody>
        </table>
        <div className="board-upcoming">
          <h3>다가오는 공휴일</h3>
          {upcoming.length === 0 ? <p className="board-note">등록된 공휴일이 없습니다.</p> : <ul>
            {upcoming.map((holiday, index) => <li key={holiday.date} className={index === 0 ? 'is-next' : undefined}>
              <span className="board-upcoming-day">{holiday.month}월 {holiday.day}일</span>
              <strong>{holiday.name}</strong>
              <span className="board-upcoming-dday">{holiday.days === 0 ? '오늘' : `D-${holiday.days}`}</span>
            </li>)}
          </ul>}
        </div>
      </div>
    </Card>

    <Card title="USD / KRW" className="board-rate">
      {rate.data ? <>
        <p className="board-big">{rate.data.value.toLocaleString('ko-KR', { minimumFractionDigits: 2 })}</p>
        <p className={`board-sub ${rate.data.change > 0 ? 'is-up' : rate.data.change < 0 ? 'is-down' : ''}`}>
          {arrow} {Math.abs(rate.data.change).toFixed(2)} ({Math.abs(rate.data.changePercent).toFixed(2)}%)
        </p>
        <p className="board-note">{rate.data.asOf} 기준{rate.data.stale ? ' · 갱신 지연' : ''}</p>
      </> : <div aria-hidden="true"><Skeleton height="3rem" /></div>}
    </Card>

    <Card title="세계 시각" className="board-server">
      <ul className="board-zones" aria-label="세계 시각">
        {zones.map(({ label, zone }) => <li key={zone}><span>{label}</span><strong>{now.toLocaleTimeString('ko-KR', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false })}</strong></li>)}
      </ul>

    </Card>

    <Card title="GeekNews" className="board-news">
      {news.data ? <ol>
        {news.data.items.slice(0, 7).map((item) => <li key={item.id}>
          <a href={item.link} target="_blank" rel="noreferrer">{item.title}</a>
          <span>{item.published ? ago(new Date(item.published).getTime() / 1000) : ""}</span>
        </li>)}
      </ol> : <div aria-hidden="true"><Skeleton height="12rem" /></div>}
    </Card>

    <Card title="국내 기술 블로그" className="board-news board-blogs">
      {blogs.data ? <ol>
        {blogs.data.items.filter((item, index, all) => all.findIndex((other) => other.title === item.title) === index).slice(0, 7).map((item) => <li key={item.id}>
          <a href={item.link} target="_blank" rel="noreferrer">{item.title}</a>
          <span>{item.source}</span>
        </li>)}
      </ol> : <div aria-hidden="true"><Skeleton height="8rem" /></div>}
    </Card>
  </main>;
}
