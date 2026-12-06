import { useState } from 'react';
import { Skeleton, SkeletonRegion } from './Skeleton';
import { CircleCheckBig, CircleDot, FolderPlus, GitCommitHorizontal, GitMerge, GitPullRequest, Rocket, type LucideIcon } from 'lucide-react';

export type ActivityItem = { id: string; t: number; kind: string; repo: string; title: string; url: string | null; detail: string | null };
export type ActivitySnapshot = { available: boolean; items: ActivityItem[] };

const kinds: Record<string, { label: string; icon: LucideIcon; group: 'commit' | 'issue' | 'pr' | 'etc' }> = {
  commit: { label: '커밋', icon: GitCommitHorizontal, group: 'commit' },
  'issue-opened': { label: '이슈 등록', icon: CircleDot, group: 'issue' },
  'issue-closed': { label: '이슈 완료', icon: CircleCheckBig, group: 'issue' },
  'issue-reopened': { label: '이슈 재오픈', icon: CircleDot, group: 'issue' },
  'pr-opened': { label: 'PR 등록', icon: GitPullRequest, group: 'pr' },
  'pr-closed': { label: 'PR 닫음', icon: GitPullRequest, group: 'pr' },
  'pr-merged': { label: 'PR 병합', icon: GitMerge, group: 'pr' },
  release: { label: '릴리스', icon: Rocket, group: 'etc' },
  'repo-created': { label: '저장소 생성', icon: FolderPlus, group: 'etc' },
};
const filters = [['all', '전체'], ['commit', '커밋'], ['issue', '이슈'], ['pr', 'PR'], ['etc', '기타']] as const;

const dayFormat = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

export function ActivityPanel({ snapshot, error }: { snapshot: ActivitySnapshot | null; error: string | null }) {
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('all');
  const items = (snapshot?.items ?? []).filter((item) => filter === 'all' || (kinds[item.kind]?.group ?? 'etc') === filter);
  const days: { label: string; items: ActivityItem[] }[] = [];
  for (const item of items) {
    const label = dayFormat.format(new Date(item.t * 1000));
    if (days.at(-1)?.label === label) days.at(-1)!.items.push(item);
    else days.push({ label, items: [item] });
  }
  return <article className="manual-panel">
    <header>
      <h2>활동</h2>
      <p>GitHub의 공개 저장소에서 있었던 최근 커밋, 이슈, PR을 시간순으로 모았습니다. 서버가 10분마다 수집해 PostgreSQL에 저장합니다.</p>
    </header>
    {error && <p className="update resource-error" role="status">{error}</p>}
    {!snapshot && !error && <SkeletonRegion label="활동을 불러오는 중">
      <ul className="activity-list" aria-hidden="true">{Array.from({ length: 8 }, (_, index) => <li key={index} className="activity-item"><Skeleton width="1.1rem" height="1.1rem" /><div><Skeleton height="1rem" width={`${55 + ((index * 13) % 35)}%`} /><Skeleton height=".7rem" width="25%" /></div><Skeleton width="2.4rem" height=".75rem" /></li>)}</ul>
    </SkeletonRegion>}
    {snapshot && !snapshot.available && <p className="history-empty">기록 저장소(PostgreSQL)에 연결할 수 없어 활동을 보여 줄 수 없습니다.</p>}
    {snapshot?.available && <>
      <div className="history-ranges activity-filters" role="group" aria-label="활동 종류">
        {filters.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key}
          className={filter === key ? 'history-range history-range-active' : 'history-range'} onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      {days.length === 0 && <p className="history-empty">아직 수집된 활동이 없습니다.</p>}
      {days.map((day) => <section key={day.label} className="activity-day">
        <h3>{day.label}</h3>
        <ul className="activity-list">
          {day.items.map((item) => {
            const meta = kinds[item.kind] ?? { label: item.kind, icon: CircleDot, group: 'etc' as const };
            const Icon = meta.icon;
            return <li key={item.id} className={`activity-item activity-${item.kind}`}>
              <Icon size={18} aria-hidden="true" />
              <div>
                {item.url ? <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a> : <span>{item.title}</span>}
                <small>{meta.label} · {item.repo.split('/').pop()}{item.detail ? ` · ${item.detail}` : ''}</small>
              </div>
              <time dateTime={new Date(item.t * 1000).toISOString()}>{timeFormat.format(new Date(item.t * 1000))}</time>
            </li>;
          })}
        </ul>
      </section>)}
      <p className="market-note">공개 저장소의 활동만 보이며, 비공개 저장소의 활동은 포함되지 않습니다. 커밋은 최근 푸시 기준이라 오래된 기록은 없을 수 있습니다.</p>
    </>}
  </article>;
}
