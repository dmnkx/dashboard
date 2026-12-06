import { ArrowUpRight } from 'lucide-react';
import { Screenshot, Table } from './ManualKit';
import architecture from './manuals/architecture-ops.svg';

const repositoryUrl = 'https://github.com/dmnkx/dashboard';

const hardening: [string, string][] = [
  ['읽기 전용 파일시스템', '컨테이너 안에서 파일을 쓸 수 없습니다.'],
  ['권한 제거(cap_drop ALL)', '리눅스 특수 권한을 모두 내려놓고 실행합니다.'],
  ['no-new-privileges', '실행 중 권한이 올라가지 못하게 막습니다.'],
  ['비루트 사용자(65534)', '관리자 권한이 없는 사용자로 실행합니다.'],
  ['비밀값 분리', '코드·환경 변수에 두지 않고 1Password에서 배포할 때 읽기 전용 볼륨으로 넣습니다.'],
  ['관리자 인증', '할 일 같은 업무 기능은 OTP로 인증한 세션에서만 열립니다.'],
];

export function OpsPanel() {
  return <article className="manual-panel">
    <header>
      <h2>운영 구조</h2>
      <p>이 사이트(dmnkx.com)가 어떻게 돌아가는지 보여 줍니다. Intel N100 미니 PC 한 대에서 Docker로 운영하고,
        소스와 서버 설정을 모두 git으로 관리합니다.</p>
      <a className="dashboard-link" href={repositoryUrl} target="_blank" rel="noreferrer">
        GitHub 저장소 열기<ArrowUpRight size={14} aria-hidden="true" />
      </a>
    </header>

    <section aria-labelledby="ops-diagram">
      <h3 id="ops-diagram">구조도</h3>
      <p>왼쪽은 방문 트래픽, 오른쪽은 배포와 비밀값 주입 흐름입니다. 방문자와 관리자 모두 HTTPS로 프록시를 거쳐 대시보드에 닿고,
        배포는 <code>deploy.sh</code>가 1Password의 비밀값을 볼륨에 넣은 뒤 이미지를 새로 빌드합니다.</p>
      <Screenshot wide src={architecture} alt="dmnkx.com 운영 구조도: 방문 트래픽 흐름과 배포·비밀값 주입 흐름"
        caption="구조도 — 대시보드 저장소의 커밋 f02b971 기준으로 작성(내부 주소와 관리 포트는 생략)" />
    </section>

    <section aria-labelledby="ops-stack">
      <h3 id="ops-stack">구성</h3>
      <ul>
        <li><strong>서버</strong>: Chatreey T8 · Intel N100 · 16GB · 1TB</li>
        <li><strong>프록시</strong>: nginx-proxy-manager가 도메인 라우팅과 HTTPS 인증서를 맡습니다.</li>
        <li><strong>앱</strong>: React(Vite) 화면과 FastAPI 백엔드를 하나의 컨테이너 이미지로 빌드합니다.</li>
        <li><strong>부가 서비스</strong>: PostgreSQL, Portainer. 대시보드는 연결 상태만 확인합니다.</li>
        <li><strong>외부 연동</strong>: Todoist(관리자 전용), GeekNews 피드, 포트폴리오 저장소(빌드 때 포함).</li>
      </ul>
    </section>

    <section aria-labelledby="ops-security">
      <h3 id="ops-security">보안과 운영 원칙</h3>
      <Table head={['항목', '내용']} rows={hardening} />
    </section>

    <section aria-labelledby="ops-deploy">
      <h3 id="ops-deploy">배포</h3>
      <p>명령 하나로 비밀값 동기화, 빌드, 재시작이 끝납니다. 대시보드 소스와 서버 설정(compose)은 각각 git 저장소로 관리합니다.</p>
    </section>
  </article>;
}
