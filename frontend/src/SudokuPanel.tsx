import { ArrowUpRight } from 'lucide-react';
import { ManualHeader, Screenshot } from './ManualKit';
import screenshot from './manuals/sudoku.png';
import architecture from './manuals/architecture-sudoku.svg';

const repositoryUrl = 'https://github.com/dmnkx/sudoku-web';
const playUrl = 'https://sudoku-calm-puzzle.duefate.chatgpt.site';

export function SudokuPanel() {
  return <article className="manual-panel">
    <ManualHeader name="스도쿠 (sudoku-web)" repository={repositoryUrl}>
      HTML, CSS, JavaScript로 만든 반응형 단일 페이지 스도쿠 게임입니다. 외부 게임 라이브러리나 서버 저장소 없이 동작하며, 편안하게 혼자 즐기는 것을 목표로 했습니다.
    </ManualHeader>

    <p><a className="dashboard-link" href={playUrl} target="_blank" rel="noreferrer">
      지금 플레이하기<ArrowUpRight size={14} aria-hidden="true" />
    </a></p>

    <Screenshot src={screenshot} alt="스도쿠 게임 화면: 9×9 보드와 숫자 패드" caption="스도쿠 게임 화면 — 9×9 보드, 난이도 선택, 숫자 패드" />

    <section aria-labelledby="sudoku-features">
      <h3 id="sudoku-features">주요 기능</h3>
      <ul>
        <li>쉬움·보통·어려움 난이도(난이도별 검증된 퍼즐 5개씩), 직전에 플레이한 퍼즐은 가능한 한 피해서 무작위로 고릅니다.</li>
        <li>즉시 오답 표시(빨간색 유지), 타이머, 실수 횟수 표시. 실수 제한은 없습니다.</li>
        <li>모든 칸이 정답이면 타이머를 멈추고 걸린 시간과 실수 횟수를 보여 준 뒤, 같은 난이도로 다시 플레이할 수 있습니다.</li>
        <li>3×3 경계, 선택한 행/열/박스, 같은 숫자, 키보드 포커스를 뚜렷하게 구분합니다.</li>
        <li>마우스·터치·키보드를 모두 지원하고, 각 칸과 버튼에 접근 가능한 이름을 붙였습니다.</li>
      </ul>
    </section>

    <section aria-labelledby="sudoku-architecture">
      <h3 id="sudoku-architecture">구조</h3>
      <p>페이지가 입력·타이머·오류 표시를 맡고, 퍼즐 생성과 정답 검사는 lib/sudoku가 담당합니다. 서버 저장 없이 브라우저에서만 동작합니다.</p>
      <Screenshot wide src={architecture} alt="sudoku-web 구조도: 주요 모듈과 데이터·호출 흐름"
        caption="구조도 — 소스 저장소의 커밋 cc5d0d3 기준으로 작성" />
    </section>

    <section aria-labelledby="sudoku-usage">
      <h3 id="sudoku-usage">사용법</h3>
      <ul>
        <li>난이도를 고르고 칸을 선택한 뒤 숫자 패드 또는 키보드 <code>1</code>~<code>9</code>로 입력합니다.</li>
        <li><code>Backspace</code> / <code>Delete</code> 또는 지우기 버튼으로 입력을 지웁니다. 처음부터 있던 숫자는 수정할 수 없습니다.</li>
        <li>새 게임 버튼으로 같은 난이도의 새 퍼즐을 시작합니다.</li>
      </ul>
      <p>현재 게임 저장, 메모 모드, 힌트, 로그인, 온라인 순위는 제공하지 않습니다. 게임 상태는 메모리에만 있어 새로고침하면 초기화됩니다.</p>
    </section>

    <section aria-labelledby="sudoku-tech">
      <h3 id="sudoku-tech">구현 · 검증</h3>
      <ul>
        <li>퍼즐 데이터는 <code>{'{ difficulty, puzzle, solution }'}</code> 형태의 81자리 문자열로 관리합니다. 외부 API는 없습니다.</li>
        <li>Node 기본 테스트 기능으로 모든 퍼즐의 길이·숫자 범위·단서/정답 일치·스도쿠 규칙·유일해 여부와 완료 판정을 검증합니다.</li>
        <li>모바일·데스크톱 레이아웃, 포커스 표시, 색상 대비를 확인하고 배포 빌드를 통과시켜 배포했습니다.</li>
      </ul>
    </section>
  </article>;
}
