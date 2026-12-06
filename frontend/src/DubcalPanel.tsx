import { Code, ManualHeader, Table, Screenshot } from './ManualKit';
import architecture from './manuals/architecture-dubcal.svg';

const repositoryUrl = 'https://github.com/dmnkx/dubCal';

const controls: [string, string][] = [
  ['Alt + 마우스 왼쪽 버튼 드래그', '달력 안쪽을 끌어 위치를 옮깁니다. 모니터 작업 영역 가장자리 16 논리 픽셀 안으로 가면 붙습니다(모서리는 가로·세로 함께).'],
  ['오른쪽 아래 모서리 손잡이 드래그', '크기를 조절합니다. 최소 700×500 논리 픽셀입니다.'],
  ['Alt + 마우스 오른쪽 버튼', '메뉴: 이전 달, 다음 달, 이번 달, Google 연결, 새로고침, 설정, 종료'],
  ['날짜 더블클릭', '일정 입력 창을 엽니다.'],
  ['일정 제목 더블클릭', '날짜·시간과 상세 정보를 수정하거나 삭제합니다.'],
];
const fields: [string, string][] = [
  ['제목, 설명/메모, 장소/온라인 회의 링크', '기본 정보'],
  ['시작·종료 날짜와 시간, 종일 일정', '날짜는 YYYY-MM-DD, 시간은 24시간제 HH:MM. 선택 버튼으로 날짜 달력과 시·분 선택기를 열 수 있고, 밤을 넘기거나 여러 날에 걸친 일정도 지원합니다.'],
  ['일정 색상', '캘린더 기본색 또는 Google 일정 색상 11개'],
  ['공개 범위', '캘린더 기본 설정, 비공개, 공개'],
  ['일정 상태', '바쁨 또는 한가함'],
  ['알림', '캘린더 기본 알림 사용, 또는 팝업·이메일 알림을 최대 5개(시작 전 0~40320분)'],
];

export function DubcalPanel() {
  return <article className="manual-panel">
    <ManualHeader name="dubCal" repository={repositoryUrl}>
      Windows 바탕화면에 붙여 쓰는 Rust 월간 달력 위젯입니다. 기본 Google 캘린더를 조회하고, 날짜를 더블클릭해 일정을 추가·수정·삭제할 수 있습니다.
    </ManualHeader>

    <section aria-labelledby="dubcal-features">
      <h3 id="dubcal-features">주요 기능</h3>
      <ul>
        <li>제목 표시줄과 작업 표시줄 항목 없이 Explorer 바탕화면의 자식 창으로 붙고, 일반 앱 창은 위젯 위에 표시됩니다. Win+D로 바탕화면을 표시할 때도 달력을 쓸 수 있습니다.</li>
        <li>Google 캘린더 조회, 일정 추가·수정·삭제. 반복 일정은 표시만 하고 편집은 Google Calendar에서 합니다.</li>
        <li>위치와 크기를 자동 저장하고 다음 실행에서 복원합니다. 화면 배치가 바뀌면 현재 모니터 안으로 보정합니다.</li>
        <li>라이트·다크 테마 10종과 0~80% 투명도</li>
      </ul>
      <p>Windows 10/11을 대상으로 합니다. Explorer의 <code>SHELLDLL_DefView</code> 구조를 사용하므로 Windows 버전에 따라 바탕화면 연결이 실패할 수 있고, 실패하면 위젯에 오류와 재시도 버튼이 표시됩니다.</p>
    </section>

    <section aria-labelledby="dubcal-architecture">
      <h3 id="dubcal-architecture">구조</h3>
      <p>입력은 화면 스레드가 받고, Google 호출은 별도 작업 스레드가 처리합니다. 로그인 토큰은 OS 자격 증명 저장소에 보관하고, 창 위치·투명도 같은 설정만 appearance.json에 저장합니다.</p>
      <Screenshot wide src={architecture} alt="dubCal 구조도: 주요 모듈과 데이터·호출 흐름"
        caption="구조도 — 소스 저장소의 커밋 d5295d6 기준으로 작성" />
    </section>

    <section aria-labelledby="dubcal-install">
      <h3 id="dubcal-install">다운로드 · 빌드</h3>
      <p>미리 빌드된 배포 파일(릴리스)은 없고, 소스에서 직접 빌드합니다. Windows에 <a href="https://rustup.rs/" target="_blank" rel="noreferrer">Rust</a>와 Visual Studio Build Tools의 <strong>C++ 데스크톱 개발</strong> 워크로드를 설치한 뒤 프로젝트 폴더에서 실행합니다.</p>
      <Code>{`git clone ${repositoryUrl}.git
cd dubCal
cargo build --release`}</Code>
      <p>WSL 등 Linux에서 Windows x64용으로 교차 빌드할 수도 있습니다.</p>
      <Code>cargo build --release --target x86_64-pc-windows-gnu --offline</Code>
      <p>결과 파일은 <code>target/x86_64-pc-windows-gnu/release/dubCal.exe</code>입니다. 실행하면 바탕화면에 달력이 붙고, EXE를 다시 실행하면 닫혀 있던 위젯이 다시 보입니다. Windows 로그인 시 자동 실행은 포함하지 않습니다.</p>
    </section>

    <section aria-labelledby="dubcal-google">
      <h3 id="dubcal-google">Google 연결</h3>
      <ol>
        <li>달력에서 <strong>Alt + 우클릭 → Google 연결</strong>을 선택합니다.</li>
        <li>브라우저에서 로그인하고 권한을 승인합니다(대기 3분, 취소 가능). 자동으로 브라우저가 열리지 않으면 상태 창의 <strong>로그인 페이지 열기</strong> 또는 <strong>로그인 링크 복사</strong>를 사용합니다.</li>
        <li>로그인 토큰은 Windows 자격 증명 관리자에 저장됩니다. 실패하면 상태 창의 <strong>오류 내용 복사</strong>로 내용을 확인할 수 있습니다.</li>
      </ol>
      <h4>개발자용 OAuth 설정</h4>
      <ol>
        <li>Google Cloud 프로젝트에서 Google Calendar API를 사용 설정합니다.</li>
        <li>Google Auth Platform에서 동의 화면을 설정합니다. 테스트 상태라면 사용할 계정을 테스트 사용자에 추가합니다.</li>
        <li>OAuth 클라이언트를 <strong>데스크톱 앱</strong> 유형으로 만들고 JSON을 내려받습니다.</li>
        <li>빌드할 때 환경 변수로 경로를 지정합니다. 클라이언트 ID와 보안 비밀번호만 빌드 결과에 포함되고 원본 JSON은 소스에 복사하지 않습니다.</li>
      </ol>
      <Code>DUBCAL_OAUTH_JSON="/absolute/path/to/desktop-oauth.json" cargo build --release --target x86_64-pc-windows-gnu --offline</Code>
      <p>환경 변수 없이 빌드하면 EXE 옆의 <code>google-oauth.json</code>을 읽습니다. 데스크톱 앱에 포함된 OAuth 클라이언트 정보는 실행 파일에서 추출될 수 있으니, 사용자 토큰이나 서비스 계정 키는 실행 파일에 넣지 마세요.</p>
    </section>

    <section aria-labelledby="dubcal-usage">
      <h3 id="dubcal-usage">사용법</h3>
      <Table head={['조작', '동작']} rows={controls} />
      <p>Alt + 우클릭 메뉴는 이전 달·이번 달·다음 달을 눌러도 유지되어 연속 이동할 수 있고, 바깥 클릭이나 Esc로 닫습니다. 달력 상단에는 <code>yyyy년 mm월</code>만 표시합니다. 위젯을 닫으려면 <strong>Alt + 우클릭 → 종료</strong>를 선택합니다. Explorer를 재시작해서 위젯이 사라지면 EXE를 다시 실행하세요.</p>
    </section>

    <section aria-labelledby="dubcal-events">
      <h3 id="dubcal-events">일정 입력과 수정</h3>
      <p>날짜를 더블클릭하면 입력 창이 열립니다. 백그라운드 조회 중에도 입력할 수 있고, 저장·삭제를 전송하는 동안만 입력이 잠깁니다. 입력 오류는 저장 전에 표시하며 저장에 실패해도 입력 내용은 유지됩니다.</p>
      <Table head={['항목', '설명']} rows={fields} />
      <p>반복 일정 편집, 참석자 초대, Google Meet 자동 생성, 첨부파일 추가는 Google Calendar에서 사용합니다. 종일 일정의 종료 날짜는 마지막으로 포함할 날짜입니다.</p>
    </section>

    <section aria-labelledby="dubcal-theme">
      <h3 id="dubcal-theme">테마와 투명도</h3>
      <p><strong>Alt + 우클릭 → 설정 · 테마 / 투명도</strong>에서 바꿉니다.</p>
      <ul>
        <li><strong>라이트</strong>: 페이퍼, 아이보리, 민트, 스카이, 라벤더</li>
        <li><strong>다크</strong>: 미드나이트, 차콜, 포레스트, 오션, 플럼</li>
        <li><strong>투명도</strong>: 0~80%(0%는 불투명). 글자와 버튼을 포함한 위젯 전체에 적용됩니다.</li>
        <li><strong>기본값 복원</strong>: 미드나이트 테마, 투명도 0%</li>
      </ul>
      <p>설정은 <code>%LOCALAPPDATA%\DeskCalendar\appearance.json</code>에 자동 저장됩니다.</p>
    </section>

    <section aria-labelledby="dubcal-check">
      <h3 id="dubcal-check">Windows 실행 확인 항목</h3>
      <p>교차 빌드는 Linux에서 수행하므로, 아래는 실제 Windows에서 확인해야 합니다.</p>
      <ol>
        <li>제목 표시줄과 작업 표시줄 항목 없이 달력이 보이는지</li>
        <li>메모장 같은 일반 앱 창이 위젯 위에 표시되는지</li>
        <li>Win+D를 두 번 눌러도 위젯이 남는지</li>
        <li>Alt 드래그 이동과 손잡이 크기 조절 후 재실행 시 위치·크기가 복원되는지</li>
        <li>날짜 더블클릭 후 한글 입력과 저장</li>
        <li>Google 연결, 새로고침, 종료</li>
      </ol>
    </section>
  </article>;
}
