import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';

const profileUrl = 'https://github.com/dmnkx';
const apiUrl = 'https://api.github.com/users/dmnkx';

type GitHubProfile = { name: string | null; avatar_url: string; bio: string | null };
type GitHubRepository = { id: number; name: string; html_url: string; description: string | null };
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
      readGitHub<GitHubRepository[]>(`${apiUrl}/repos?type=owner&sort=updated&per_page=6`, signal),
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
    {!data && <p className="update" role="status">{failed ? 'GitHub 정보를 불러오지 못했습니다.' : 'GitHub 정보를 불러오는 중'}</p>}
    {data && <div className="repository-section">
      <h2>최근 공개 저장소</h2>
      {data.repositories.length ? <ul className="github-repositories">
        {data.repositories.map((repository) => (
          <li key={repository.id}>
            <a className="dashboard-link" href={repository.html_url} target="_blank" rel="noreferrer">
              <span>
                <strong>{repository.name}</strong>
                {repository.description && <span className="github-repository-description">{repository.description}</span>}
              </span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul> : <p className="update">공개 저장소가 없습니다.</p>}
    </div>}
  </section>;
}
