import type { MouseEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';

export type ProjectItem = { path: string; name: string; summary: string; stack: string };

export function ProjectsPanel({ projects, navigate }: {
  projects: ProjectItem[];
  navigate: (event: MouseEvent<HTMLAnchorElement>, path: string) => void;
}) {
  return <article className="manual-panel">
    <header>
      <h2>프로젝트</h2>
      <p>GitHub에 공개한 프로젝트 중 소개할 만한 것들입니다. 프로젝트를 고르면 기능과 실행 방법을 볼 수 있습니다.</p>
    </header>
    {projects.map((project) => <section key={project.path} aria-label={project.name}>
      <h3><a href={project.path} onClick={(event) => navigate(event, project.path)}>{project.name}</a></h3>
      <p>{project.summary}</p>
      <p className="projects-stack">{project.stack}</p>
    </section>)}
    <p>더 많은 저장소는 <a href="https://github.com/dmnkx" target="_blank" rel="noreferrer">GitHub 프로필<ArrowUpRight size={12} aria-hidden="true" /></a>에서 볼 수 있습니다.</p>
  </article>;
}
