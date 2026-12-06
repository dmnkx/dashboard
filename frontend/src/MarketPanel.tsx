export type MarketItem = {
  id: string; label: string; status: 'ok' | 'unconfigured' | 'error'; stale: boolean; message: string | null;
  unit?: string; value?: number; change?: number; changePercent?: number | null; asOf?: string;
  series?: number[]; basis?: string; source?: string;
};
export type MarketSnapshot = { items: MarketItem[]; updatedAt: number | null; refreshSeconds: number };

const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });

function Sparkline({ values, tone }: { values: number[]; tone: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const points = values.map((value, index) =>
    `${(index / (values.length - 1)) * 100},${34 - ((value - min) / span) * 30}`).join(' ');
  return <svg className={`market-spark ${tone}`} viewBox="0 0 100 38" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={points} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
  </svg>;
}

function Card({ item }: { item: MarketItem }) {
  if (item.status !== 'ok' || item.value === undefined) {
    return <li className="market-card market-card-empty">
      <strong>{item.label}</strong>
      <span>{item.message ?? '값을 가져오지 못했습니다.'}</span>
    </li>;
  }
  const change = item.change ?? 0;
  // 국내 관례: 상승은 빨강, 하락은 파랑
  const tone = change > 0 ? 'market-up' : change < 0 ? 'market-down' : 'market-flat';
  const arrow = change > 0 ? '▲' : change < 0 ? '▼' : '–';
  return <li className="market-card">
    <div className="market-card-head">
      <strong>{item.label}</strong>
      {item.basis && <small>{item.basis}</small>}
    </div>
    <div className="market-value">{number.format(item.value)}<small>{item.unit}</small></div>
    <div className={`market-change ${tone}`}>
      {arrow} {signed.format(change)}{item.changePercent != null && ` (${signed.format(item.changePercent)}%)`}
    </div>
    <Sparkline values={item.series ?? []} tone={tone} />
    <div className="market-foot">
      <span>{item.asOf} 기준 · 최근 {item.series?.length ?? 0}일</span>
      {item.stale && <span className="market-stale" title={item.message ?? ''}>갱신 지연</span>}
    </div>
    {item.source && <small className="market-source">{item.source}</small>}
  </li>;
}

export function MarketPanel({ snapshot, error }: { snapshot: MarketSnapshot | null; error: string | null }) {
  return <article className="manual-panel">
    <header>
      <h2>시장 지표</h2>
      <p>원/달러 환율과 미국 대표 지수·ETF의 추이입니다. 서버가 무료 공개 데이터 출처에서 1시간에 한 번 가져와 보관하고,
        방문자 수와 상관없이 외부 호출은 늘지 않습니다.</p>
    </header>
    {error && <p className="update resource-error" role="status">{error}</p>}
    {!snapshot && !error && <p className="update" role="status">지표 확인 중</p>}
    {snapshot && <ul className="market-grid">{snapshot.items.map((item) => <Card key={item.id} item={item} />)}</ul>}
    <p className="market-note">
      환율은 유럽중앙은행이 영업일에 하루 한 번 고시하는 기준환율이라 실시간 시세와 다를 수 있습니다. 주가는 지연될 수 있습니다.
      참고용 정보이며 투자 판단의 근거로 쓰지 마세요.
      {snapshot?.updatedAt && ` 마지막 갱신 ${new Date(snapshot.updatedAt * 1000).toLocaleString('ko-KR')}`}
    </p>
  </article>;
}
