import { Code, ManualHeader, Screenshot, Table } from './ManualKit';
import screenshot from './manuals/sssh.png';
import architecture from './manuals/architecture-sssh.svg';

const repositoryUrl = 'https://github.com/dmnkx/homebrew-sssh';

const commands: [string, string][] = [
  ['sssh', '선택 가능한 Host가 있으면 TUI로 고른 뒤 접속. Host가 없으면 에러'],
  ['sssh <alias>', '해당 별명으로 바로 접속'],
  ['sssh connect <alias>', '위와 같음'],
  ['sssh list', '선택 가능한 Host를 한 줄씩 출력'],
  ['sssh add <alias>', 'Host 블록 추가 (같은 별명이 있으면 실패 — edit 사용)'],
  ['sssh edit <alias>', '이번에 넘긴 플래그만 변경. --user ""로 필드 삭제 가능'],
  ['sssh rm <alias>', '해당 별명 제거. 블록에 별명이 하나뿐이면 블록 전체 삭제'],
  ['sssh show <alias>', '그 Host를 SSH config 형식 텍스트로 출력'],
];
const addFlags: [string, string][] = [
  ['--host (필수)', 'HostName (IP 또는 DNS)'],
  ['--user', 'User'],
  ['--port', 'Port'],
  ['--key', 'IdentityFile'],
  ['--jump', 'ProxyJump'],
];
const common: [string, string][] = [
  ['--config <경로>', 'SSH config 파일. 기본값은 ~/.ssh/config'],
  ['--print-cmd', 'ssh를 실행하지 않고, 실행할 명령 문자열만 출력'],
];
const keys: [string, string][] = [
  ['↑ / ↓', '커서 이동'],
  ['글자 입력', '별명·HostName·User 필터 (대소문자 무시)'],
  ['Backspace / Delete', '필터 한 글자 삭제'],
  ['Enter', '현재 항목으로 접속 (맞는 항목이 없으면 아무 일도 없음)'],
  ['Esc, Ctrl+C', '종료 (접속 안 함)'],
  ['q', '필터가 비어 있을 때만 종료. 필터 입력 중이면 글자 q'],
];

export function SsshPanel() {
  return <article className="manual-panel">
    <ManualHeader name="sssh" repository={repositoryUrl}>
      <code>~/.ssh/config</code>의 Host 별명을 터미널에서 고른 뒤 SSH로 접속하고, 호스트 블록을 조회·추가·수정·삭제하는 CLI입니다.
      인자 없이 실행하면 호스트를 고르는 TUI가 열리고, 실제 접속은 시스템 <code>ssh</code>를 그대로 실행합니다(SSH를 다시 구현하지 않습니다).
    </ManualHeader>

    <Screenshot src={screenshot} alt="sssh 실행 화면: list, show, --print-cmd 명령 출력"
      caption="실행 예 — 예시 config로 실행한 list, show, --print-cmd 결과" />


    <section aria-labelledby="sssh-about">
      <h3 id="sssh-about">sssh란?</h3>
      <p>이미 <code>~/.ssh/config</code>에 있는 <strong>Host 별명</strong>으로 접속하고, 그 블록을 커맨드라인에서 관리합니다.</p>
      <p>와일드카드 Host(<code>Host *</code>, <code>Host *.internal</code> 등)는 목록·접속 대상에서 빠집니다. <code>Host prod staging</code>처럼 한 블록에 별명이 여러 개면 각각 따로 고를 수 있습니다.</p>
      <p>접속 시 실행되는 명령은 대략 <code>ssh &lt;alias&gt;</code>입니다. 별명만 넘기므로 User, Port, IdentityFile, ProxyJump 등은 OpenSSH가 config를 읽어 적용하며, sssh가 옵션을 다시 조립하지 않습니다.</p>
    </section>

    <section aria-labelledby="sssh-features">
      <h3 id="sssh-features">주요 기능</h3>
      <ul>
        <li><strong>TUI 선택</strong> — 인자 없이 <code>sssh</code>를 실행하고, 필터한 뒤 Enter로 접속</li>
        <li><strong>바로 접속</strong> — <code>sssh &lt;alias&gt;</code> 또는 <code>sssh connect &lt;alias&gt;</code></li>
        <li><strong>Config CRUD</strong> — <code>list</code>, <code>add</code>, <code>edit</code>, <code>rm</code>, <code>show</code>로 <code>~/.ssh/config</code> 관리</li>
        <li><strong>OpenSSH 그대로</strong> — 실제 <code>ssh</code>를 Exec하므로 기존 config가 그대로 동작</li>
        <li><strong>안전한 저장</strong> — 덮어쓰기 전 <code>&lt;경로&gt;.bak</code> 백업, 디렉터리 0700, 파일 0600</li>
      </ul>
    </section>

    <section aria-labelledby="sssh-architecture">
      <h3 id="sssh-architecture">구조</h3>
      <p>~/.ssh/config를 sshcfg가 읽어 Host 목록을 만들고, 별명이 있으면 바로, 없으면 선택 화면(tui)을 거쳐 connect가 ssh로 프로세스를 교체합니다. 수정 명령은 저장 전에 .bak을 만듭니다.</p>
      <Screenshot wide src={architecture} alt="sssh 구조도: 주요 모듈과 데이터·호출 흐름"
        caption="구조도 — 소스 저장소의 커밋 3ca7c56 기준으로 작성" />
    </section>

    <section aria-labelledby="sssh-install">
      <h3 id="sssh-install">다운로드 · 설치</h3>
      <h4>Homebrew</h4>
      <Code>{`brew tap dmnkx/sssh
brew trust dmnkx/sssh
brew install sssh`}</Code>
      <p><code>brew trust</code> 단계를 건너뛰면 설치되지 않습니다. 반드시 <code>tap</code> → <code>trust</code> → <code>install</code> 순서로 실행하세요.</p>
      <p>예전 클론에 Formula가 없다면 탭을 다시 등록합니다.</p>
      <Code>{`brew untap dmnkx/sssh
brew tap dmnkx/sssh
brew trust dmnkx/sssh
brew install sssh`}</Code>
      <p>이미 tap과 trust를 마쳤다면 <code>brew update</code> 후 <code>brew install sssh</code>만 실행해도 됩니다. 로컬에 Go가 없어도 GitHub Releases 바이너리로 설치됩니다.</p>
      <h4>소스에서 빌드 (Go 1.24+)</h4>
      <Code>{`git clone ${repositoryUrl}.git
cd homebrew-sssh
go build -o sssh .
./sssh --help`}</Code>
      <p>PATH에 <code>ssh</code>가 있어야 합니다.</p>
    </section>

    <section aria-labelledby="sssh-quickstart">
      <h3 id="sssh-quickstart">빠른 시작</h3>
      <Code>{`# 대화형 호스트 선택
sssh

# 별명으로 접속
sssh prod

# 접속하지 않고 ssh 명령만 보기
sssh --print-cmd prod

# 선택 가능한 호스트 목록
sssh list

# Host 블록 추가 / 수정 / 조회 / 삭제
sssh add prod --host 10.0.0.1 --user ubuntu --port 22 --key ~/.ssh/id_ed25519
sssh edit prod --user ubuntu
sssh show prod
sssh rm prod

# 다른 config 파일 사용
sssh --config /tmp/myconfig list`}</Code>
      <p>config 파일이 없으면 빈 config로 취급하고(에러로 끝내지 않음), 저장할 때 기존 파일이 있으면 먼저 백업합니다.</p>
    </section>

    <section aria-labelledby="sssh-commands">
      <h3 id="sssh-commands">명령</h3>
      <Table head={['명령', '하는 일']} rows={commands} />
      <h4>sssh add 플래그</h4>
      <Table head={['플래그', 'SSH 키워드']} rows={addFlags} />
      <p>별명에 <code>*</code>, <code>?</code>, <code>!</code>가 들어가면 거부합니다.</p>
      <h4>공통 플래그</h4>
      <Table head={['플래그', '설명']} rows={common} />
    </section>

    <section aria-labelledby="sssh-tui">
      <h3 id="sssh-tui">TUI 키</h3>
      <Table head={['키', '동작']} rows={keys} />
    </section>

    <section aria-labelledby="sssh-license">
      <h3 id="sssh-license">라이선스</h3>
      <p><a href={`${repositoryUrl}/blob/main/LICENSE`} target="_blank" rel="noreferrer">MIT</a></p>
    </section>
  </article>;
}
