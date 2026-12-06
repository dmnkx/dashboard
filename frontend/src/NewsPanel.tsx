import { ArrowUpRight, Clock, User } from 'lucide-react';
import { SkeletonNews } from './Skeleton';

export type NewsItem = {
  id: string;
  title: string;
  link: string;
  summary: string;
  author: string | null;
  published: string | null;
};

export type NewsSnapshot = {
  title: string | null;
  items: NewsItem[];
  fetchedAgo: number;
  error: string | null;
};

const siteUrl = 'https://news.hada.io';
const relative = new Intl.RelativeTimeFormat('ko-KR', { numeric: 'auto' });
const fullDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

function timeAgo(value: string, now: number) {
  const seconds = Math.round((new Date(value).getTime() - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return '방금 전';
}

export function NewsPanel({ snapshot, error }: { snapshot: NewsSnapshot | null; error: string | null }) {
  if (!snapshot) return error ? <p className="update resource-error" role="status">{error}</p> : <SkeletonNews label="피드를 불러오는 중" />;

  const now = Date.now();
  const warning = error ?? snapshot.error;
  return <div className="news-panel">
    {warning && <p className="resource-error" role="status">{warning} 이전에 받은 목록을 보여 줍니다.</p>}
    {!snapshot.items.length && <p className="update">표시할 글이 없습니다.</p>}
    <ol className="news-list">
      {snapshot.items.map((item) => {
        const published = item.published && !Number.isNaN(new Date(item.published).getTime()) ? item.published : null;
        return <li key={item.id} className="news-item">
          <a className="news-title" href={item.link} target="_blank" rel="noreferrer">{item.title}</a>
          {item.summary && <p className="news-summary">{item.summary}</p>}
          <span className="news-meta">
            {published && <time dateTime={published} title={fullDate.format(new Date(published))}>
              <Clock size={13} aria-hidden="true" />{timeAgo(published, now)}
            </time>}
            {item.author && <span><User size={13} aria-hidden="true" />{item.author}</span>}
          </span>
        </li>;
      })}
    </ol>
    <a className="dashboard-link news-open" href={siteUrl} target="_blank" rel="noreferrer">
      GeekNews에서 열기<ArrowUpRight size={14} aria-hidden="true" />
    </a>
  </div>;
}
