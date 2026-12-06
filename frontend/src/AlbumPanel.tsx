import { Code, ManualHeader, Screenshot } from './ManualKit';
import screenshot from './manuals/album.png';
import architecture from './manuals/architecture-album.svg';

const repositoryUrl = 'https://github.com/dmnkx/album-fl';

export function AlbumPanel() {
  return <article className="manual-panel">
    <ManualHeader name="앨범 (album-fl)" repository={repositoryUrl}>
      갤러리에서 고른 사진을 <strong>앱 안으로 복사</strong>해 보관하는 Flutter 앨범 앱입니다. 휴대폰 사진첩에서 원본을 지워도 앱에 있는 사진은 그대로 남습니다. iOS, Android, Web을 지원합니다.
    </ManualHeader>

    <Screenshot src={screenshot} alt="앨범 앱 웹 실행 화면: 사진이 격자로 표시된 모습" caption="웹으로 실행한 앨범 앱 화면(저장소의 스크린샷입니다. 현재 버전과 일부 모양이 다를 수 있습니다)." />

    <section aria-labelledby="album-features">
      <h3 id="album-features">주요 기능</h3>
      <ul>
        <li>처음에는 빈 화면에 <strong>사진 추가</strong> 버튼만 보입니다.</li>
        <li>추가한 사진은 갤러리처럼 기본 4열 그리드로 표시되며, 두 손가락으로 모으거나 벌리면 3~6열로 바뀝니다. 사진을 탭하면 전체화면에서 확대/축소할 수 있습니다.</li>
        <li>우측 상단 <strong>편집</strong>을 누르면 드래그로 순서를 바꾸거나 사진을 삭제할 수 있고, <strong>완료</strong>로 보기 모드로 돌아갑니다.</li>
        <li>사진이 화면보다 길면 그리드를 스크롤할 수 있습니다.</li>
      </ul>
    </section>

    <section aria-labelledby="album-architecture">
      <h3 id="album-architecture">구조</h3>
      <p>화면(ui)은 AlbumService만 호출하고, 서비스는 PhotoRepository 인터페이스에만 의존합니다. 실행 환경에 따라 앱 문서 폴더(모바일·데스크톱) 또는 IndexedDB(웹) 구현이 연결됩니다.</p>
      <Screenshot wide src={architecture} alt="album-fl 구조도: 주요 모듈과 데이터·호출 흐름"
        caption="구조도 — 소스 저장소의 커밋 0e70d94 기준으로 작성" />
    </section>

    <section aria-labelledby="album-storage">
      <h3 id="album-storage">저장 방식</h3>
      <p>사진은 갤러리 경로를 가리키지 않고, 앱이 소유한 저장소에 바이트를 복사합니다.</p>
      <ul>
        <li><strong>iOS / Android</strong>: 앱 문서 디렉터리(<code>photos/</code>)</li>
        <li><strong>Web</strong>: 브라우저 IndexedDB</li>
      </ul>
    </section>

    <section aria-labelledby="album-run">
      <h3 id="album-run">내려받기 · 실행</h3>
      <p>배포 파일은 없고 소스에서 실행합니다. <a href="https://docs.flutter.dev/get-started/install" target="_blank" rel="noreferrer">Flutter SDK</a>가 필요합니다.</p>
      <Code>{`git clone ${repositoryUrl}.git
cd album-fl
flutter pub get
flutter run`}</Code>
      <p>플랫폼을 지정하려면 아래 명령을 사용합니다.</p>
      <Code>{`flutter run -d ios
flutter run -d android
flutter run -d chrome`}</Code>
    </section>

    <section aria-labelledby="album-test">
      <h3 id="album-test">테스트</h3>
      <p>비즈니스 로직은 생성자 주입으로 분리되어 있어, 가짜 저장소·피커로 유닛/위젯 테스트를 돌립니다.</p>
      <Code>{`flutter test
flutter analyze`}</Code>
    </section>
  </article>;
}
