import type { CSSProperties } from 'react';

// 데이터를 불러오는 동안 최종 화면과 비슷한 자리를 잡아 주는 자리 표시입니다.
export function Skeleton({ width, height, className = '' }: { width?: string; height?: string; className?: string }) {
  const style: CSSProperties = { width, height };
  return <span className={`skeleton ${className}`.trim()} style={style} aria-hidden="true" />;
}

// 스크린 리더에는 한 번만 "불러오는 중"으로 알리고 안쪽 자리 표시는 숨깁니다.
export function SkeletonRegion({ label = '불러오는 중', className, children }: { label?: string; className?: string; children: React.ReactNode }) {
  return <div className={className} role="status" aria-busy="true" aria-live="polite">
    <span className="visually-hidden">{label}</span>
    {children}
  </div>;
}

export function SkeletonNews({ rows = 8, label = '소식을 불러오는 중' }: { rows?: number; label?: string }) {
  return <SkeletonRegion label={label} className="news-panel">
    <ol className="news-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => <li key={index} className="news-item">
        <Skeleton height="1.05rem" width={`${62 + ((index * 17) % 30)}%`} />
        <Skeleton height=".75rem" width="28%" />
      </li>)}
    </ol>
  </SkeletonRegion>;
}

export function SkeletonCards({ count = 3, height = '7rem', label = '불러오는 중' }: { count?: number; height?: string; label?: string }) {
  return <SkeletonRegion label={label} className="skeleton-cards">
    {Array.from({ length: count }, (_, index) => <div key={index} className="skeleton-card" aria-hidden="true">
      <Skeleton height="1rem" width="45%" />
      <Skeleton height={height} />
      <Skeleton height=".75rem" width="60%" />
    </div>)}
  </SkeletonRegion>;
}

export function SkeletonLines({ rows = 4, label = '불러오는 중' }: { rows?: number; label?: string }) {
  return <SkeletonRegion label={label} className="skeleton-lines">
    {Array.from({ length: rows }, (_, index) => <Skeleton key={index} height="1.1rem" width={`${96 - index * 9}%`} />)}
  </SkeletonRegion>;
}
