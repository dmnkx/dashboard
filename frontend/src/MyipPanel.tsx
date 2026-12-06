import { Code, ManualHeader, Screenshot } from './ManualKit';
import screenshot from './manuals/myip.png';
import architecture from './manuals/architecture-myip.svg';

const repositoryUrl = 'https://github.com/dmnkx/homebrew-myip';

export function MyipPanel() {
  return <article className="manual-panel">
    <ManualHeader name="myip" repository={repositoryUrl}>
      명령줄에서 로컬 IPv4와 공인 IPv4를 출력하는 작은 CLI입니다. 기본 네트워크 경로의 IPv4와 인터넷에서 보이는 공인 IPv4를 알려 줍니다.
    </ManualHeader>

    <Screenshot src={screenshot} alt="myip 실행 화면: 로컬 IPv4와 공인 IPv4 출력"
      caption="실행 예 — 로컬·공인 IPv4 출력(IP는 일부 가렸습니다)" />


    <section aria-labelledby="myip-features">
      <h3 id="myip-features">주요 기능</h3>
      <ul>
        <li><strong>로컬·공인 IPv4</strong> — 한 번 실행으로 둘 다 출력</li>
        <li><strong>조회 재시도</strong> — 공인 IP는 엔드포인트가 실패하면 다른 주소로 조회</li>
        <li><strong>Homebrew 탭</strong> — <code>brew tap</code> → <code>brew trust</code> → <code>brew install</code> 3단계</li>
        <li><strong>태그 릴리스</strong> — 테스트 통과 후 macOS(Apple Silicon·Intel)와 Linux(arm·x86_64) 바이너리 빌드</li>
      </ul>
    </section>

    <section aria-labelledby="myip-architecture">
      <h3 id="myip-architecture">구조</h3>
      <p>main이 인자를 파싱해 조회를 실행하면 output이 로컬 주소(UDP 소켓)와 공인 IP(공용 서비스 3곳을 순서대로 시도)를 차례로 출력합니다.</p>
      <Screenshot wide src={architecture} alt="myip 구조도: 주요 모듈과 데이터·호출 흐름"
        caption="구조도 — 소스 저장소의 커밋 b34c874 기준으로 작성" />
    </section>

    <section aria-labelledby="myip-install">
      <h3 id="myip-install">다운로드 · 설치</h3>
      <p>macOS에서는 Homebrew와 이 탭을 설치하기 전에 <strong>Xcode Command Line Tools</strong>가 필요합니다. 설치 여부는 <code>xcode-select -p</code>로 확인합니다.</p>
      <Code>xcode-select --install</Code>
      <h4>Homebrew</h4>
      <Code>{`brew tap dmnkx/myip
brew trust dmnkx/myip
brew install myip`}</Code>
      <p><code>brew trust</code> 단계를 건너뛰면 설치되지 않습니다. 반드시 <code>tap</code> → <code>trust</code> → <code>install</code> 순서로 실행하세요.</p>
      <p>설치 시 GitHub Releases의 미리 빌드된 바이너리를 받습니다.</p>
      <h4>소스에서 (Rust 툴체인 필요)</h4>
      <Code>{`git clone ${repositoryUrl}.git
cd homebrew-myip
cargo install --path .`}</Code>
      <p>미리 빌드된 아카이브는 <a href={`${repositoryUrl}/releases`} target="_blank" rel="noreferrer">GitHub Releases</a>에서도 받을 수 있습니다.</p>
    </section>

    <section aria-labelledby="myip-usage">
      <h3 id="myip-usage">사용법</h3>
      <p>인자 없이 실행하면 두 주소를 모두 출력합니다.</p>
      <Code>myip</Code>
      <Code whole>{`local: 192.168.x.x
public: x.x.x.x`}</Code>
      <Code>{`myip --version
myip --help`}</Code>
    </section>

    <section aria-labelledby="myip-license">
      <h3 id="myip-license">라이선스</h3>
      <p><a href={`${repositoryUrl}/blob/main/LICENSE`} target="_blank" rel="noreferrer">MIT</a></p>
    </section>
  </article>;
}
