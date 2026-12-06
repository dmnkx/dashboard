import { Skeleton, SkeletonRegion } from './Skeleton';

export type Aircraft = {
  callsign: string; country: string | null; lon: number; lat: number; altitude: number | null; onGround: boolean;
  speed: number | null; track: number | null; climb: number | null;
};
export type Quake = { mag: number | null; place: string | null; time: number; depth: number | null; url: string | null };
export type Iss = { lat: number; lon: number; altitude: number; speed: number; visibility: string | null; time: number | null };
export type Kp = { latest: number; time: string; series: number[] };
type Source<T> = { data: T | null; stale: boolean; updatedAt: number | null };
export type SkySnapshot = { aircraft: Source<Aircraft[]>; quakes: Source<Quake[]>; iss: Source<Iss>; kp: Source<Kp> };

const number = new Intl.NumberFormat('ko-KR');
const BOX = { lamin: 37.2, lamax: 37.9, lomin: 126.5, lomax: 127.4 };
const SEOUL = { lat: 37.5665, lon: 126.978 };

function ago(seconds: number) {
  const diff = Math.max(0, Date.now() / 1000 - seconds);
  if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))}분 전`;
  if (diff < 86400) return `${Math.round(diff / 3600)}시간 전`;
  return `${Math.round(diff / 86400)}일 전`;
}

function phase(flight: Aircraft) {
  if (flight.onGround) return '지상';
  if ((flight.climb ?? 0) > 2) return '상승';
  if ((flight.climb ?? 0) < -2) return '하강';
  return '순항';
}

function StaleNote({ source }: { source: Source<unknown> }) {
  return source.stale ? <span className="market-stale"> · 갱신 지연(마지막 값)</span> : null;
}

function Radar({ flights }: { flights: Aircraft[] }) {
  const x = (lon: number) => ((lon - BOX.lomin) / (BOX.lomax - BOX.lomin)) * 100;
  const y = (lat: number) => ((BOX.lamax - lat) / (BOX.lamax - BOX.lamin)) * 100;
  return <svg className="sky-radar" viewBox="0 0 100 100" role="img" aria-label={`서울 상공 항공기 ${flights.length}대 위치`}>
    {[15, 30, 45].map((r) => <circle key={r} cx={x(SEOUL.lon)} cy={y(SEOUL.lat)} r={r} className="sky-ring" vectorEffect="non-scaling-stroke" />)}
    <circle cx={x(SEOUL.lon)} cy={y(SEOUL.lat)} r="1.4" className="sky-seoul" />
    <text x={x(SEOUL.lon) + 2.5} y={y(SEOUL.lat) - 2} className="sky-label">서울</text>
    {flights.map((flight) => <g key={`${flight.callsign}-${flight.lon}`} transform={`translate(${x(flight.lon)} ${y(flight.lat)}) rotate(${flight.track ?? 0})`}>
      <path d="M0,-3 L2,2.5 L0,1.2 L-2,2.5 Z" className={flight.onGround ? 'sky-plane sky-plane-ground' : 'sky-plane'}>
        <title>{`${flight.callsign} · ${flight.altitude !== null ? `${number.format(Math.round(flight.altitude))}m` : '고도 없음'}`}</title>
      </path>
    </g>)}
  </svg>;
}

function IssMap({ iss }: { iss: Iss }) {
  const x = ((iss.lon + 180) / 360) * 360;
  const y = ((90 - iss.lat) / 180) * 180;
  const kx = ((SEOUL.lon + 180) / 360) * 360, ky = ((90 - SEOUL.lat) / 180) * 180;
  return <svg className="sky-iss-map" viewBox="0 0 360 180" role="img" aria-label={`ISS 현재 위치 위도 ${iss.lat.toFixed(1)} 경도 ${iss.lon.toFixed(1)}`}>
    {[30, 60, 90, 120, 150].map((v) => <line key={`h${v}`} x1="0" x2="360" y1={v} y2={v} className={v === 90 ? 'sky-equator' : 'sky-grid'} vectorEffect="non-scaling-stroke" />)}
    {[60, 120, 180, 240, 300].map((v) => <line key={`v${v}`} y1="0" y2="180" x1={v} x2={v} className="sky-grid" vectorEffect="non-scaling-stroke" />)}
    <circle cx={kx} cy={ky} r="2" className="sky-seoul" />
    <text x={kx + 4} y={ky - 3} className="sky-label">서울</text>
    <circle cx={x} cy={y} r="9" className="sky-iss-halo" />
    <circle cx={x} cy={y} r="3.5" className="sky-iss-dot" />
  </svg>;
}

const kpLevel = (kp: number) => kp >= 9 ? '극심한 자기폭풍(G5)' : kp >= 8 ? '심한 자기폭풍(G4)' : kp >= 7 ? '강한 자기폭풍(G3)'
  : kp >= 6 ? '중간 자기폭풍(G2)' : kp >= 5 ? '약한 자기폭풍(G1)' : kp >= 4 ? '활동적' : '조용함';

export function SkyPanel({ snapshot, error }: { snapshot: SkySnapshot | null; error: string | null }) {
  const aircraft = snapshot?.aircraft.data ?? null;
  const flying = aircraft?.filter((flight) => !flight.onGround).length ?? 0;
  return <article className="manual-panel">
    <header>
      <h2>하늘</h2>
      <p>지금 서울 상공을 나는 항공기, 동아시아의 최근 지진, 국제우주정거장(ISS)의 위치, 오로라와 관련된 지자기 지수를 보여 줍니다.
        서버가 출처별로 일정 시간 보관한 값을 15초마다 읽어 옵니다.</p>
    </header>
    {error && <p className="update resource-error" role="status">{error}</p>}
    {!snapshot && !error && <SkeletonRegion label="하늘 정보를 불러오는 중" className="sky-grid-cards">
      <div className="sky-card sky-card-wide" aria-hidden="true"><Skeleton height="1rem" width="35%" /><div className="sky-aircraft"><Skeleton height="16rem" /><Skeleton height="16rem" /></div></div>
      {[0, 1, 2].map((index) => <div key={index} className="sky-card" aria-hidden="true"><Skeleton height="1rem" width="50%" /><Skeleton height="9rem" /><Skeleton height=".75rem" width="70%" /></div>)}
    </SkeletonRegion>}
    {snapshot && <div className="sky-grid-cards">
      <section className="sky-card sky-card-wide" aria-labelledby="sky-aircraft">
        <h3 id="sky-aircraft">서울 상공 항공기{aircraft ? ` · 비행 중 ${flying}대` : ''}<StaleNote source={snapshot.aircraft} /></h3>
        {!aircraft && <p className="history-empty">항공기 정보를 아직 가져오지 못했습니다.</p>}
        {aircraft && <div className="sky-aircraft">
          <Radar flights={aircraft} />
          <table className="history-uptime">
            <thead><tr><th>편명</th><th>고도</th><th>속도</th><th>상태</th></tr></thead>
            <tbody>{aircraft.slice(0, 12).map((flight) => <tr key={`${flight.callsign}-${flight.lon}`}>
              <td>{flight.callsign}</td>
              <td>{flight.altitude !== null ? `${number.format(Math.round(flight.altitude))} m` : '—'}</td>
              <td>{flight.speed !== null ? `${flight.speed} km/h` : '—'}</td>
              <td>{phase(flight)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        {aircraft?.length === 0 && <p className="history-empty">지금 이 범위에는 항공기가 없습니다.</p>}
      </section>

      <section className="sky-card" aria-labelledby="sky-quakes">
        <h3 id="sky-quakes">동아시아 최근 지진 (규모 3 이상)<StaleNote source={snapshot.quakes} /></h3>
        {!snapshot.quakes.data && <p className="history-empty">지진 정보를 아직 가져오지 못했습니다.</p>}
        <ul className="sky-quake-list">
          {(snapshot.quakes.data ?? []).map((quake) => <li key={`${quake.time}-${quake.place}`} className={(quake.mag ?? 0) >= 5 ? 'sky-quake-big' : undefined}>
            <b>{quake.mag?.toFixed(1)}</b>
            <span>{quake.url ? <a href={quake.url} target="_blank" rel="noreferrer">{quake.place}</a> : quake.place}
              <small>{ago(quake.time)}{quake.depth !== null ? ` · 깊이 ${Math.round(quake.depth)}km` : ''}</small></span>
          </li>)}
        </ul>
      </section>

      <section className="sky-card" aria-labelledby="sky-iss">
        <h3 id="sky-iss">국제우주정거장(ISS)<StaleNote source={snapshot.iss} /></h3>
        {!snapshot.iss.data && <p className="history-empty">ISS 위치를 아직 가져오지 못했습니다.</p>}
        {snapshot.iss.data && <>
          <IssMap iss={snapshot.iss.data} />
          <p className="sky-facts">위도 {snapshot.iss.data.lat.toFixed(1)}° · 경도 {snapshot.iss.data.lon.toFixed(1)}° · 고도 {snapshot.iss.data.altitude}km ·
            속도 {number.format(snapshot.iss.data.speed)}km/h · {snapshot.iss.data.visibility === 'daylight' ? '낮 지역' : snapshot.iss.data.visibility === 'eclipsed' ? '밤 지역' : '일출·일몰 부근'}</p>
        </>}
      </section>

      <section className="sky-card" aria-labelledby="sky-kp">
        <h3 id="sky-kp">오로라 · 지자기 지수(Kp)<StaleNote source={snapshot.kp} /></h3>
        {!snapshot.kp.data && <p className="history-empty">지자기 지수를 아직 가져오지 못했습니다.</p>}
        {snapshot.kp.data && <>
          <p className="sky-kp-now"><b>{snapshot.kp.data.latest.toFixed(1)}</b> / 9 · {kpLevel(snapshot.kp.data.latest)}</p>
          <div className="sky-kp-bars" role="img" aria-label={`최근 24시간 Kp ${snapshot.kp.data.series.map((value) => value.toFixed(1)).join(', ')}`}>
            {snapshot.kp.data.series.map((value, index) => <span key={index} className={value >= 5 ? 'sky-kp-storm' : value >= 4 ? 'sky-kp-active' : undefined}
              style={{ height: `${Math.max(6, (value / 9) * 100)}%` }} title={`Kp ${value.toFixed(1)}`} />)}
          </div>
          <p className="sky-facts">최근 24시간(3시간 단위). 값이 높을수록 오로라가 낮은 위도까지 내려옵니다. 한국처럼 중위도에서 오로라가 보이는 일은 매우 드뭅니다.</p>
        </>}
      </section>
    </div>}
    <p className="market-note">
      출처: <a href="https://opensky-network.org/" target="_blank" rel="noreferrer">The OpenSky Network</a>(항공기),
      {' '}<a href="https://earthquake.usgs.gov/" target="_blank" rel="noreferrer">USGS</a>(지진),
      {' '}<a href="https://wheretheiss.at/" target="_blank" rel="noreferrer">Where the ISS at?</a>(ISS),
      {' '}<a href="https://www.swpc.noaa.gov/" target="_blank" rel="noreferrer">NOAA SWPC</a>(지자기 지수).
      항공기는 수신기가 받은 공개 비행 신호(ADS-B)만 보여 주므로 일부 항공기는 빠질 수 있고, 지진 위치 이름은 원문(영문)입니다. 참고용 정보이며 안전·경보 판단에 쓰지 마세요.
    </p>
  </article>;
}
