import { ArrowUpRight, Clock, MessageSquare } from 'lucide-react';
import { SkeletonNews } from './Skeleton';

export type TechItem = {
  id: string; title: string; link: string; source: string; meta: string; published: string | null; discussion?: string;
};
export type TechSnapshot = { items: TechItem[]; available: boolean; stale: boolean; updatedAt: number | null };

const relative = new Intl.RelativeTimeFormat('ko-KR', { numeric: 'auto' });
const fullDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

function timeAgo(value: string) {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return '방금 전';
}

export const techSources = {
  hn: { label: 'Hacker News', note: '해외 개발자 커뮤니티의 지금 인기 글입니다.', credit: ['Hacker News', 'https://news.ycombinator.com/'] },
  blogs: { label: '국내 기술 블로그', note: '네이버 D2, 카카오 테크, 토스 테크의 새 글입니다. 제목과 링크만 모아 보여 줍니다.', credit: null },
  security: { label: '보안 취약점', note: '미국 CISA가 "실제로 악용되고 있다"고 등록한 취약점의 최근 목록입니다. 쓰는 소프트웨어가 있다면 업데이트 대상인지 확인하세요.',
    credit: ['CISA Known Exploited Vulnerabilities', 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog'] },
} as const;
export type TechKind = keyof typeof techSources;

export function TechNewsPanel({ kind, snapshot, error }: { kind: TechKind; snapshot: TechSnapshot | null; error: string | null }) {
  const source = techSources[kind];
  if (!snapshot) return error ? <p className="update resource-error" role="status">{error}</p> : <SkeletonNews rows={kind === 'hn' ? 10 : 8} label="소식을 불러오는 중" />;
  return <div className="news-panel">
    <p className="update">{source.note}</p>
    {(error || snapshot.stale) && <p className="resource-error" role="status">{error ?? '최신 목록을 가져오지 못했습니다.'} 이전에 받은 목록을 보여 줍니다.</p>}
    {!snapshot.available && !error && <p className="resource-error" role="status">소식을 아직 가져오지 못했습니다.</p>}
    {snapshot.available && !snapshot.items.length && <p className="update">표시할 글이 없습니다.</p>}
    <ol className="news-list">
      {snapshot.items.map((item) => <li key={item.id} className="news-item">
        <a className="news-title" href={item.link} target="_blank" rel="noreferrer">{item.title}</a>
        <span className="news-meta">
          {item.published && !Number.isNaN(new Date(item.published).getTime()) && <time dateTime={item.published} title={fullDate.format(new Date(item.published))}>
            <Clock size={13} aria-hidden="true" />{timeAgo(item.published)}
          </time>}
          <span>{kind === 'blogs' ? item.source : item.meta}</span>
          {item.discussion && <a href={item.discussion} target="_blank" rel="noreferrer"><MessageSquare size={13} aria-hidden="true" />토론</a>}
        </span>
        {kind === 'security' && <p className="news-summary">{item.meta}</p>}
      </li>)}
    </ol>
    {source.credit && <a className="dashboard-link news-open" href={source.credit[1]} target="_blank" rel="noreferrer">
      {source.credit[0]}에서 열기<ArrowUpRight size={14} aria-hidden="true" />
    </a>}
  </div>;
}
