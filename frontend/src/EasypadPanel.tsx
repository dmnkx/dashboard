import { Code, ManualHeader, Screenshot, Table } from './ManualKit';
import screenshot from './manuals/easypad.png';
import architecture from './manuals/architecture-easypad.svg';

const repositoryUrl = 'https://github.com/dmnkx/homebrew-easypad';

const tabs: [string, string][] = [
  ['새 탭 (Markdown)', '⌘N 또는 ⌘T, 또는 탭 줄의 +'],
  ['새 일반 텍스트 탭', '⇧⌘N 또는 ⇧⌘T'],
  ['새 창', '파일 > 새 창'],
  ['다음 / 이전 탭', '⌃Tab / ⌃⇧Tab'],
  ['탭 닫기', '⌘W, 또는 탭의 ×'],
  ['창 닫기 (모든 탭)', '⇧⌘W'],
  ['다른 탭 닫기, 오른쪽 탭 닫기', '탭을 우클릭'],
];
const files: [string, string][] = [
  ['열기', '⌘O (어떤 확장자든 엽니다)'],
  ['저장', '⌘S'],
  ['다른 이름으로 저장', '⇧⌘S (파일 형식과 인코딩을 고릅니다)'],
  ['모두 저장', '⌥⌘S'],
  ['인쇄', '⌘P'],
  ['페이지 설정', '파일 > 페이지 설정 (머리글, 바닥글, 여백)'],
];
const markdown: [string, string][] = [
  ['제목 6단계 (메뉴 줄의 제목 버튼)', '# ~ ######'],
  ['굵게 ⌘B', '**글**'],
  ['기울임꼴 ⌘I', '*글*'],
  ['취소선 ⇧⌘X', '~~글~~'],
  ['링크 ⌘K', '[글](주소)'],
  ['목록 (메뉴 줄의 목록 버튼)', '-, 1., - [ ]'],
  ['표 (메뉴 줄의 표 버튼)', '| a | b |'],
  ['이미지 (메뉴 줄의 이미지 버튼)', '![](경로)'],
  ['서식 지우기 ⌘\\', ''],
];
const editing: [string, string][] = [
  ['찾기', '⌘F'],
  ['다음 / 이전 찾기', 'F3 / ⇧F3'],
  ['바꾸기', '⌥⌘F'],
  ['줄로 이동', '⌘G'],
  ['시간/날짜 넣기', 'F5'],
  ['선택한 글을 Bing으로 검색', '⌘E'],
  ['확대 / 축소 / 원래대로', '⌘= / ⌘- / ⌘0'],
  ['자동 줄 바꿈', '⌥Z'],
];

export function EasypadPanel() {
  return <article className="manual-panel">
    <ManualHeader name="EasyPad" repository={repositoryUrl}>
      Windows 11 메모장을 macOS용으로 다시 만든 텍스트 편집기입니다. Swift와 AppKit으로 새로 만든 네이티브 앱이며,
      Microsoft가 만들거나 보증한 앱이 아니고 Microsoft와 관계가 없습니다.
    </ManualHeader>

    <Screenshot src={screenshot} alt="EasyPad 창: 제목 표시줄 안의 탭, 메뉴 줄, 서식이 적용된 Markdown 문서"
      caption="EasyPad 창 — 제목 표시줄 안의 탭, 메뉴 줄, 서식이 적용된 Markdown 문서" />

    <section aria-labelledby="easypad-features">
      <h3 id="easypad-features">주요 기능</h3>
      <ul>
        <li><strong>제목 표시줄 안의 탭</strong> — 탭마다 닫기 버튼이 있고, 저장하지 않은 탭은 점(●)으로 표시됩니다.</li>
        <li><strong>세션 유지</strong> — 앱을 끄면 열려 있던 탭과 저장하지 않은 글까지 보관했다가 다음에 켤 때 되살립니다. 끌 때 저장 여부를 묻지 않습니다.</li>
        <li><strong>Markdown 서식 보기</strong> — 제목, 굵게, 기울임꼴, 취소선, 링크, 목록, 표, 이미지를 서식이 적용된 모습으로 편집하고, 원문 보기(구문)로 언제든 바꿀 수 있습니다.</li>
        <li><strong>인코딩과 줄 끝 유지</strong> — ANSI, UTF-8, UTF-8(BOM), UTF-16 LE/BE와 CRLF, LF, CR을 감지해 열고 저장할 때 그대로 유지합니다.</li>
        <li><strong>메모장의 나머지 기능</strong> — 찾기와 바꾸기, 줄 이동, 시간/날짜 삽입, 확대/축소, 자동 줄 바꿈, 상태 표시줄, 인쇄, <code>.LOG</code> 파일.</li>
        <li>한국어와 영어(macOS 언어 설정을 따름), Apple Silicon과 Intel 모두 지원하는 유니버설 앱</li>
      </ul>
    </section>

    <section aria-labelledby="easypad-architecture">
      <h3 id="easypad-architecture">구조</h3>
      <p>AppDelegate가 세션을 복원하고, DocumentController가 파일 종류를 정해 Document를 만듭니다. Document가 TextFile로 인코딩을 보존하며 읽고 저장하고, EditorWindowController가 탭과 Markdown 서식을 담당합니다.</p>
      <Screenshot wide src={architecture} alt="easypad 구조도: 주요 모듈과 데이터·호출 흐름"
        caption="구조도 — 소스 저장소의 커밋 42274ea 기준으로 작성" />
    </section>

    <section aria-labelledby="easypad-install">
      <h3 id="easypad-install">다운로드 · 설치</h3>
      <p>요구 사항: macOS 13 (Ventura) 이상, Homebrew로 설치할 경우 <a href="https://brew.sh" target="_blank" rel="noreferrer">Homebrew</a></p>
      <h4>Homebrew (권장)</h4>
      <Code>{`brew tap dmnkx/easypad
brew trust dmnkx/easypad
brew install easypad`}</Code>
      <p><code>/Applications/EasyPad.app</code>으로 설치됩니다.</p>
      <p><code>brew trust</code> 단계를 건너뛰면 설치되지 않습니다. 반드시 <code>tap</code> → <code>trust</code> → <code>install</code> 순서로 실행하세요.</p>
      <h4>직접 내려받기</h4>
      <ol>
        <li><a href={`${repositoryUrl}/releases/latest`} target="_blank" rel="noreferrer">Releases</a>에서 <code>EasyPad.zip</code>을 내려받아 압축을 풉니다.</li>
        <li><code>EasyPad.app</code>을 응용 프로그램 폴더로 옮깁니다.</li>
        <li>Apple 공증을 받지 않은 앱이라 처음 열 때 macOS가 막습니다. 터미널에서 아래 명령을 한 번 실행하면 열립니다.</li>
      </ol>
      <Code>xattr -dr com.apple.quarantine /Applications/EasyPad.app</Code>
      <p>또는 앱을 한 번 열어 차단 메시지를 본 뒤 <strong>시스템 설정 &gt; 개인정보 보호 및 보안</strong> 맨 아래의 <strong>그래도 열기</strong>를 누릅니다. Homebrew로 설치하면 이 과정이 자동으로 처리됩니다.</p>
    </section>

    <section aria-labelledby="easypad-usage">
      <h3 id="easypad-usage">사용법</h3>
      <h4>탭과 창</h4>
      <Table head={['하려는 일', '방법']} rows={tabs} />
      <p>새 탭은 Markdown 문서로 시작합니다. 서식 없는 글만 쓸 때는 일반 텍스트 탭을 여세요.</p>
      <h4>파일</h4>
      <Table head={['하려는 일', '방법']} rows={files} />
      <p>Finder에서 파일을 Dock의 EasyPad 아이콘에 끌어다 놓아도 열립니다.</p>
      <h4>Markdown 서식</h4>
      <p>창 안 메뉴 줄의 버튼이나 서식 메뉴로 서식을 적용합니다.</p>
      <Table head={['서식', '저장되는 Markdown']} rows={markdown} />
      <ul>
        <li><strong>표</strong>는 표 버튼을 눌러 나오는 격자에서 마우스로 크기를 골라 넣고, 같은 메뉴에서 행과 열을 추가하거나 지웁니다.</li>
        <li><strong>이미지</strong>를 넣고 저장하면 파일이 문서 옆 <code>문서이름_Images</code> 폴더로 복사되고 문서에는 상대 경로가 기록됩니다. 문서와 이 폴더를 함께 옮기면 다른 컴퓨터에서도 보입니다.</li>
        <li><strong>보기 &gt; Markdown</strong>에서 서식 보기(포맷)와 원문 보기(구문)를 바꿉니다.</li>
        <li>일반 텍스트 파일에 서식을 넣고 저장하면 Markdown 파일로 저장할지 묻습니다.</li>
      </ul>
      <h4>편집과 보기</h4>
      <Table head={['하려는 일', '단축키']} rows={editing} />
      <p>파일의 첫 줄이 <code>.LOG</code>이면 열 때마다 끝에 현재 시간과 날짜가 덧붙습니다.</p>
      <h4>설정</h4>
      <p><code>⌘,</code> 또는 메뉴 줄 오른쪽의 톱니바퀴를 누르면 설정이 탭으로 열립니다.</p>
      <ul>
        <li><strong>모양</strong> — 앱 테마 (시스템 설정 사용, 밝게, 어둡게)</li>
        <li><strong>텍스트 서식</strong> — 글꼴, 자동 줄 바꿈, 서식 켬/끔</li>
        <li><strong>EasyPad 열기</strong> — 파일을 새 탭/새 창 중 어디서 열지, 시작할 때 이전 세션을 이어갈지, 최근 사용한 파일</li>
        <li><strong>맞춤법</strong> — 맞춤법 검사, 자동 수정</li>
      </ul>
    </section>

    <section aria-labelledby="easypad-update">
      <h3 id="easypad-update">업데이트 · 삭제</h3>
      <Code>{`# 업데이트
brew upgrade easypad

# 삭제
brew uninstall easypad

# 설정과 보관된 세션(저장하지 않은 글 포함)까지 삭제
brew uninstall --zap easypad

# tap도 필요 없으면
brew untap dmnkx/easypad`}</Code>
      <p>Homebrew 없이 설치했다면 아래를 직접 지우면 됩니다.</p>
      <ul>
        <li><code>/Applications/EasyPad.app</code></li>
        <li><code>~/Library/Application Support/EasyPad</code> — 보관된 세션</li>
        <li><code>~/Library/Preferences/io.github.dmnkx.easypad.plist</code> — 설정</li>
      </ul>
    </section>

    <section aria-labelledby="easypad-limits">
      <h3 id="easypad-limits">알려진 한계</h3>
      <ul>
        <li>Apple 공증을 받지 않았습니다. Homebrew 밖에서 받으면 처음 열 때 위의 절차가 필요합니다.</li>
        <li>탭을 끌어서 순서를 바꾸거나 창으로 떼어낼 수 없습니다.</li>
        <li>찾기와 바꾸기는 macOS 기본 찾기 막대를 써서 원본의 찾기 창과 모양이 다릅니다.</li>
        <li>웹 주소로 넣은 이미지는 내려받지 않고 자리 표시 아이콘만 보입니다.</li>
        <li>인용문, 수평선, 코드 블록은 서식으로 그리지 않고 원문 그대로 보여 줍니다.</li>
        <li>원본의 Copilot 기능(쓰기, 다시 쓰기, 요약)은 Microsoft 계정과 서비스에 묶여 있어 없습니다.</li>
      </ul>
    </section>

    <section aria-labelledby="easypad-build">
      <h3 id="easypad-build">소스에서 빌드</h3>
      <p>Xcode 명령줄 도구가 필요합니다 (<code>xcode-select --install</code>).</p>
      <Code>{`git clone ${repositoryUrl}.git
cd homebrew-easypad
swift test                 # 테스트
sh scripts/bundle.sh       # build/EasyPad.app 생성`}</Code>
      <p>작업 기록과 설계 결정은 저장소의 <a href={`${repositoryUrl}/blob/main/PROCESS.md`} target="_blank" rel="noreferrer">PROCESS.md</a>에 있습니다.</p>
    </section>
  </article>;
}
