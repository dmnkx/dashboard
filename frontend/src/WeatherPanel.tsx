import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Sun, type LucideIcon } from 'lucide-react';

import { Skeleton, SkeletonRegion } from './Skeleton';

export type WeatherPart = { min: number; max: number; code: number | null; pop: number | null; precip: number } | null;
export type WeatherDay = {
  date: string; am: WeatherPart; pm: WeatherPart; min: number; max: number; sunrise?: string | null; sunset?: string | null;
};
export type WeatherCurrent = {
  time: string; temp: number; feels: number; code: number; precip: number; wind: number; humidity: number;
  pm10: number | null; pm25: number | null;
};
export type WeatherSnapshot = {
  available: boolean; stale: boolean; updatedAt: number | null; city?: string; current?: WeatherCurrent; days?: WeatherDay[];
};

export function describeWeather(code: number | null): { label: string; icon: LucideIcon } {
  if (code === null) return { label: '정보 없음', icon: Cloud };
  if (code === 0) return { label: '맑음', icon: Sun };
  if (code <= 2) return { label: '구름 조금', icon: CloudSun };
  if (code === 3) return { label: '흐림', icon: Cloud };
  if (code <= 48) return { label: '안개', icon: CloudFog };
  if (code <= 57) return { label: '이슬비', icon: CloudRain };
  if (code <= 67) return { label: '비', icon: CloudRain };
  if (code <= 77) return { label: '눈', icon: CloudSnow };
  if (code <= 82) return { label: '소나기', icon: CloudRain };
  if (code <= 86) return { label: '눈 소나기', icon: CloudSnow };
  return { label: '뇌우', icon: CloudLightning };
}

// 한국 환경부 기준(㎍/㎥)
export function dustGrade(value: number | null, kind: 'pm10' | 'pm25'): string {
  if (value === null) return '정보 없음';
  const [good, normal, bad] = kind === 'pm10' ? [30, 80, 150] : [15, 35, 75];
  return value <= good ? '좋음' : value <= normal ? '보통' : value <= bad ? '나쁨' : '매우 나쁨';
}

const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
const degrees = (value: number) => `${Math.round(value)}°`;

function dayLabel(date: string, index: number) {
  const parsed = new Date(`${date}T00:00:00`);
  const name = index === 0 ? '오늘' : index === 1 ? '내일' : `${weekdays[parsed.getDay()]}요일`;
  return { name, short: `${parsed.getMonth() + 1}/${parsed.getDate()}`, weekend: parsed.getDay() === 0 || parsed.getDay() === 6 };
}

function Part({ title, part }: { title: string; part: WeatherPart }) {
  if (!part) return <div className="weather-part weather-part-empty"><span>{title}</span><small>지남</small></div>;
  const { label, icon: Icon } = describeWeather(part.code);
  return <div className="weather-part">
    <span className="weather-part-title">{title}</span>
    <Icon size={22} aria-hidden="true" />
    <strong>{label}</strong>
    <span className="weather-temp">{degrees(part.min)} / {degrees(part.max)}</span>
    <small>{part.pop !== null ? `강수확률 ${part.pop}%` : ''}{part.precip > 0 ? ` · ${part.precip}mm` : ''}</small>
  </div>;
}

export function WeatherPanel({ snapshot, error }: { snapshot: WeatherSnapshot | null; error: string | null }) {
  const current = snapshot?.current;
  const today = current ? describeWeather(current.code) : null;
  return <article className="manual-panel">
    <header>
      <h2>서울 날씨</h2>
      <p>오늘 포함 7일의 예보를 오전(0~11시)과 오후(12~23시)로 나눠 보여 줍니다. 서버가 10분에 한 번 가져와 보관합니다.</p>
    </header>
    {error && <p className="update resource-error" role="status">{error}</p>}
    {!snapshot && !error && <SkeletonRegion label="날씨를 불러오는 중">
      <div className="weather-now" aria-hidden="true"><Skeleton width="2.5rem" height="2.5rem" /><Skeleton width="9rem" height="2.6rem" /><Skeleton width="14rem" height="2.2rem" /></div>
      <ul className="weather-days" aria-hidden="true">{Array.from({ length: 7 }, (_, index) => <li key={index} className="weather-day"><Skeleton height="1rem" width="60%" /><Skeleton height="4.2rem" /><Skeleton height="4.2rem" /></li>)}</ul>
    </SkeletonRegion>}
    {snapshot && !snapshot.available && <p className="update resource-error" role="status">날씨 정보를 아직 가져오지 못했습니다.</p>}
    {current && today && <section className="weather-now" aria-label="현재 날씨">
      <today.icon size={40} aria-hidden="true" />
      <div>
        <strong className="weather-now-temp">{current.temp.toFixed(1)}°C</strong>
        <span>{today.label} · 체감 {current.feels.toFixed(1)}°C</span>
      </div>
      <dl>
        <div><dt>습도</dt><dd>{current.humidity}%</dd></div>
        <div><dt>바람</dt><dd>{current.wind.toFixed(1)}m/s</dd></div>
        <div><dt>강수</dt><dd>{current.precip}mm</dd></div>
        <div><dt>미세먼지</dt><dd>{dustGrade(current.pm10, 'pm10')}{current.pm10 !== null && ` (${Math.round(current.pm10)})`}</dd></div>
        <div><dt>초미세먼지</dt><dd>{dustGrade(current.pm25, 'pm25')}{current.pm25 !== null && ` (${Math.round(current.pm25)})`}</dd></div>
      </dl>
    </section>}
    {snapshot?.days && <ul className="weather-days">
      {snapshot.days.map((day, index) => {
        const label = dayLabel(day.date, index);
        return <li key={day.date} className="weather-day">
          <div className="weather-day-head">
            <strong className={label.weekend ? 'weather-weekend' : undefined}>{label.name}</strong>
            <small>{label.short}</small>
            <span className="weather-temp">{degrees(day.min)} / {degrees(day.max)}</span>
          </div>
          <Part title="오전" part={day.am} />
          <Part title="오후" part={day.pm} />
        </li>;
      })}
    </ul>}
    <p className="market-note">
      날씨 데이터 출처: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a>
      (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>).
      미세먼지는 모델 추정값이라 측정소 값과 다를 수 있고, 등급은 환경부 기준입니다. 참고용 정보입니다.
      {snapshot?.updatedAt && ` 마지막 갱신 ${new Date(snapshot.updatedAt * 1000).toLocaleTimeString('ko-KR')}`}
      {snapshot?.stale && ' · 갱신 지연(마지막 값 표시 중)'}
    </p>
  </article>;
}
