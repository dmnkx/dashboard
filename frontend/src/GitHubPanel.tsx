import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { SkeletonLines } from './Skeleton';

export const profileUrl = 'https://github.com/dmnkx';
const apiUrl = 'https://api.github.com/users/dmnkx';
// Keep this order aligned with the repositories pinned on the GitHub profile.
export const favoriteRepositories = [
  'homebrew-sssh',
  'vsinger-rn',
  'album-fl',
  'sudoku-web',
  'isegyeidol-rag',
];

type GitHubProfile = { name: string | null; avatar_url: string; bio: string | null };
type GitHubRepository = { name: string; description: string | null };
type ProfileData = { profile: GitHubProfile; repositories: GitHubRepository[] };

async function readGitHub<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);
  return response.json();
}

export function GitHubPanel() {
  const [data, setData] = useState<ProfileData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    Promise.all([
      readGitHub<GitHubProfile>(apiUrl, signal),
      readGitHub<GitHubRepository[]>(`${apiUrl}/repos?type=owner&per_page=100`, signal).catch(() => []),
    ]).then(([profile, repositories]) => {
      if (!controller.signal.aborted) setData({ profile, repositories });
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);

  return <section className="github-panel" aria-labelledby="github-profile-title">
    <header className="github-profile">
      {data && <img src={data.profile.avatar_url} alt="" width={48} height={48} />}
      <div>
        <h2 id="github-profile-title">{data?.profile.name || 'dmnkx'}</h2>
        {data?.profile.name && <p>@dmnkx</p>}
        {data?.profile.bio && <p>{data.profile.bio}</p>}
      </div>
      <a className="dashboard-link" href={profileUrl} target="_blank" rel="noreferrer">
        GitHub에서 열기<ArrowUpRight size={14} aria-hidden="true" />
      </a>
    </header>
    {!data && (failed ? <p className="update" role="status">GitHub 정보를 불러오지 못했습니다.</p> : <SkeletonLines rows={3} label="GitHub 정보를 불러오는 중" />)}
    <div className="repository-section">
      <h2>즐겨찾기 저장소</h2>
      <ul className="github-repositories">
        {favoriteRepositories.map((name) => {
          const description = data?.repositories.find((repository) => repository.name === name)?.description;
          return <li key={name}>
            <a className="dashboard-link" href={`${profileUrl}/${name}`} target="_blank" rel="noreferrer">
              <span>
                <strong>{name}</strong>
                {description && <span className="github-repository-description">{description}</span>}
              </span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </li>;
        })}
      </ul>
    </div>
  </section>;
}
