import { Code, ManualHeader, Table, Screenshot } from './ManualKit';
import architecture from './manuals/architecture-rag.svg';

const repositoryUrl = 'https://github.com/dmnkx/isegyeidol-rag';

const docRules: [string, string][] = [
  ['지원 확장자', '.md, .markdown, .html, .htm (data/raw 아래 하위 폴더까지 재귀 탐색)'],
  ['Markdown', '첫 # 제목이 문서명, 각 제목이 섹션, 제목 다음의 Source: URL 행이 출처 URL(선택)'],
  ['HTML', '<main> → <article> → <body> 순으로 본문 선택, <h1>~<h6>이 섹션 경계, <link rel="canonical">이 출처 URL, script·style·nav·footer 등은 제거'],
];
const errors: [string, string][] = [
  ['벡터 DB가 없습니다', '아직 색인하지 않았거나 프로젝트 루트가 아닌 곳에서 서버를 실행한 경우입니다. mise run ingest를 실행하고 MCP 설정의 cwd를 확인하세요.'],
  ['컬렉션이 없습니다', '.rag/qdrant는 있지만 컬렉션이 없거나 불완전합니다. mise run ingest를 다시 실행하세요.'],
  ['임베딩 모델과 DB 차원이 다릅니다', '색인 때와 모델이 달라졌습니다. 모델을 바꿨다면 전체 재색인하세요.'],
  ['오프라인에서 모델 로딩 실패', '검색은 캐시된 모델만 씁니다. 인터넷이 되는 환경에서 mise run ingest로 모델을 먼저 받으세요.'],
  ['MCP 서버·도구가 안 보임', 'mise run setup 성공 여부, .venv/bin/python 존재, config.toml의 command·cwd 경로, Codex 재시작을 확인하고 mise run server로 직접 실행해 보세요.'],
  ['검색 결과가 관련 없음', '내용이 data/raw에 있는지 확인하고, HTML보다 섹션이 분명한 Markdown으로 정리하세요. 질문에 고유명사를 넣고 넓은 질문은 나눠 검색합니다.'],
];
const limits = [
  '웹 문서를 자동으로 내려받거나 갱신하지 않습니다.',
  'Markdown·HTML 외의 PDF, DOCX, 이미지는 처리하지 않습니다.',
  '청크 분할은 토큰이나 문장 경계가 아니라 문자 수 기준입니다.',
  '증분 색인과 문서별 삭제는 없고 전체 컬렉션을 다시 만듭니다.',
  '의미 검색만 제공하며 키워드 검색이나 재순위화는 없습니다.',
  '검색 결과는 근거 후보이며 사실 검증이나 답변 생성을 대신하지 않습니다.',
];

export function IsegyeidolRagPanel() {
  return <article className="manual-panel">
    <ManualHeader name="이세계아이돌 RAG MCP (isegyeidol-rag)" repository={repositoryUrl}>
      로컬에 저장한 이세계아이돌 관련 문서를 의미 기반으로 검색하는 읽기 전용 MCP 서버입니다. Codex는 <code>search_isegyeidol</code> 도구로 관련 문서 청크와 섹션, 출처 URL, 유사도 점수를 받아 답변의 근거로 씁니다.
    </ManualHeader>

    <p>원문을 자동으로 수집하지 않습니다. 사용자가 직접 준비한 Markdown 또는 HTML 파일만 색인하며, 검색과 질의 임베딩도 로컬에서 처리합니다. 답변 생성은 MCP 서버가 아니라 도구를 호출한 Codex가 맡습니다.</p>

    <section aria-labelledby="rag-features">
      <h3 id="rag-features">주요 기능</h3>
      <ul>
        <li>Markdown·HTML 문서의 제목과 섹션 추출, 긴 섹션을 겹치는 청크로 분할</li>
        <li>다국어 E5 모델(<code>intfloat/multilingual-e5-small</code>)로 한국어 문서·질의 임베딩</li>
        <li>로컬 Qdrant 벡터 DB에 문서와 메타데이터 저장, 코사인 유사도 검색</li>
        <li>검색 결과에 문서명, 섹션명, 원문 경로, 출처 URL, 점수 포함</li>
        <li>MCP로 <code>search_isegyeidol</code> 도구 제공</li>
      </ul>
    </section>

    <section aria-labelledby="rag-architecture">
      <h3 id="rag-architecture">구조</h3>
      <p>문서 적재(ingest)와 검색(MCP 서버)이 같은 index 모듈과 로컬 Qdrant DB를 공유합니다. 임베딩은 로컬 모델이 처리해 문서가 외부로 나가지 않습니다.</p>
      <Screenshot wide src={architecture} alt="isegyeidol-rag 구조도: 주요 모듈과 데이터·호출 흐름"
        caption="구조도 — 소스 저장소의 커밋 c3b0777 기준으로 작성" />
    </section>

    <section aria-labelledby="rag-flow">
      <h3 id="rag-flow">동작 구조</h3>
      <p>프로젝트는 <strong>색인 생성</strong>과 <strong>검색 서버 실행</strong>을 분리합니다.</p>
      <Code whole>{`data/raw의 Markdown·HTML 문서
            │
            ▼
      섹션 단위 파싱
            │
            ▼
  800자 청크 생성(120자 중첩)
            │
            ▼
multilingual-e5-small 문서 임베딩
            │
            ▼
     .rag/qdrant에 저장

Codex ──MCP──> search_isegyeidol
                    │
                    ▼
             질의 임베딩 생성
                    │
                    ▼
          Qdrant 코사인 유사도 검색
                    │
                    ▼
             근거 청크와 메타데이터`}</Code>
      <p><code>mise run ingest</code>는 서버를 실행하는 명령이 아니라, 문서를 임베딩해 <code>.rag/qdrant</code>에 저장하고 종료합니다. 이후 Codex가 <code>.codex/config.toml</code>을 읽고 MCP 서버를 자식 프로세스로 자동 실행합니다.</p>
    </section>

    <section aria-labelledby="rag-install">
      <h3 id="rag-install">내려받기 · 설치</h3>
      <p>필요한 것: <a href="https://mise.jdx.dev/" target="_blank" rel="noreferrer">mise</a>, Python 3.12(<code>.mise.toml</code>로 고정), 최초 설치·색인 시 인터넷 연결, 임베딩 모델을 저장할 디스크 공간.</p>
      <Code>{`git clone ${repositoryUrl}.git
cd isegyeidol-rag
mise install
mise run setup`}</Code>
      <p><code>mise run setup</code>은 <code>.venv</code>를 만들고 프로젝트를 editable 모드로 설치합니다(beautifulsoup4, sentence-transformers, qdrant-client, mcp).</p>
    </section>

    <section aria-labelledby="rag-docs">
      <h3 id="rag-docs">문서 준비와 색인</h3>
      <p>검색할 문서를 <code>data/raw/</code> 아래에 넣습니다. 원문은 적법한 방법으로 직접 준비해야 하며, 이 프로젝트는 웹사이트를 크롤링하거나 갱신하지 않습니다.</p>
      <Table head={['형식', '처리 규칙']} rows={docRules} />
      <Code whole>{`# 이세계아이돌
Source: https://example.com/isegyeidol

## 개요
이세계아이돌에 관한 설명입니다.

## 멤버
멤버에 관한 설명입니다.`}</Code>
      <p>웹페이지 전체를 저장한 HTML은 메뉴나 광고가 섞일 수 있어, 필요한 본문만 정리한 Markdown을 권합니다. 문서를 모두 넣었다면 색인을 만듭니다.</p>
      <Code>mise run ingest</Code>
      <Code whole>적재 완료: 문서 섹션 42개, 청크 137개</Code>
      <p>최초 실행에서는 Hugging Face에서 모델을 내려받을 수 있고, 이후 검색은 캐시된 모델만 사용합니다. 문서를 추가·수정·삭제한 뒤에는 같은 명령을 다시 실행합니다(전체 재색인, 파싱·임베딩이 성공한 뒤에만 기존 컬렉션을 교체).</p>
    </section>

    <section aria-labelledby="rag-codex">
      <h3 id="rag-codex">Codex에서 사용</h3>
      <p>프로젝트의 <code>.codex/config.toml</code>에 MCP 서버가 등록되어 있습니다. 경로는 본인 환경에 맞게 바꿔야 합니다.</p>
      <Code whole>{`[mcp_servers.isedol-rag]
command = "/path/to/isegyeidol-rag/.venv/bin/python"
args = ["-m", "isedol_rag.server"]
cwd = "/path/to/isegyeidol-rag"
enabled = true
required = false
enabled_tools = ["search_isegyeidol"]
default_tools_approval_mode = "auto"
startup_timeout_sec = 120
tool_timeout_sec = 120

[mcp_servers.isedol-rag.tools.search_isegyeidol]
approval_mode = "approve"`}</Code>
      <p>설치와 색인을 마친 뒤 Codex 앱이나 IDE 확장을 다시 시작하면 MCP 목록에 <code>isedol-rag</code> 서버와 <code>search_isegyeidol</code> 도구가 보입니다. 이렇게 요청해 보세요.</p>
      <Code whole>{`search_isegyeidol 도구를 사용해서 이세계아이돌의 정체성을 설명하고,
근거가 된 문서 섹션도 함께 표시해줘.`}</Code>
      <p>서버 지침은 Codex에 세 가지를 전달합니다: 답변 전에 <code>search_isegyeidol</code>을 호출할 것, 검색 결과로 반환된 문서만 근거로 쓸 것, 근거가 부족하면 추측하지 말고 문서에서 확인할 수 없다고 밝힐 것. Codex 없이 서버를 직접 띄우려면 아래를 사용합니다(HTTP 포트는 열지 않고 MCP 표준 입출력을 기다립니다).</p>
      <Code>mise run server</Code>
    </section>

    <section aria-labelledby="rag-tool">
      <h3 id="rag-tool">MCP 도구: search_isegyeidol</h3>
      <ul>
        <li><code>query</code> (string, 필수): 한국어 자연어 검색어나 질문. 공백만 입력할 수 없습니다.</li>
        <li><code>top_k</code> (integer, 선택): 반환할 결과 수. 기본 5, 1~10.</li>
      </ul>
      <Code whole>{`{
  "query": "이세계아이돌의 정체성",
  "results": [
    {
      "text": "검색된 문서 청크 본문",
      "title": "이세계아이돌",
      "section": "3.4. 정체성",
      "source_path": "data/raw/idol.html",
      "source_url": "https://example.com/isegyeidol",
      "score": 0.84
    }
  ]
}`}</Code>
      <p><code>score</code>는 코사인 유사도 기반이라, 서로 다른 질의의 점수를 정답 확률처럼 비교하면 안 됩니다. 점수가 높아도 원문이 충분한 근거인지 최종 확인해야 합니다.</p>
    </section>

    <section aria-labelledby="rag-how">
      <h3 id="rag-how">임베딩과 검색 원리</h3>
      <ul>
        <li><strong>청크 분할</strong>: 섹션 본문을 800자 단위, 120자 중첩으로 나눕니다(다음 청크 시작 간격 680자). 중요한 문장이 경계에서 잘려 검색되지 않는 문제를 줄입니다. 청크 ID는 경로·섹션·위치·본문의 SHA-256을 UUID로 바꿔 만들어, 같은 입력이면 같은 ID가 나옵니다.</li>
        <li><strong>문서 임베딩</strong>: E5 형식에 맞춰 각 청크 앞에 <code>passage: </code>를 붙이고 벡터 길이를 1로 정규화해 Qdrant <code>isegyeidol</code> 컬렉션에 저장합니다.</li>
        <li><strong>질의 임베딩</strong>: 검색어에는 <code>query: </code> 접두어를 붙이고 같은 모델·정규화를 씁니다. 접두어를 빼거나 다른 모델을 쓰면 품질과 벡터 호환성이 떨어집니다.</li>
        <li><strong>유사도 검색</strong>: 코사인 거리로 가까운 <code>top_k</code>개를 반환하며, 저장된 벡터와 현재 모델의 차원이 다르면 재색인을 요구합니다.</li>
      </ul>
    </section>

    <section aria-labelledby="rag-test">
      <h3 id="rag-test">테스트와 프로젝트 구조</h3>
      <Code>mise run test</Code>
      <p>Markdown·HTML 파싱, 청킹, 임시 Qdrant DB를 이용한 색인·검색 왕복, 입력 검증, 오류 처리, MCP 도구 인자 전달을 검증합니다.</p>
      <Code whole>{`.
├── .codex/config.toml     # Codex MCP 서버 등록
├── .mise.toml             # Python 버전과 setup/ingest/test/server 작업
├── data/raw/              # 사용자가 준비한 원문
├── isedol_rag/
│   ├── documents.py       # 문서 파싱과 청킹
│   ├── index.py           # 임베딩, Qdrant 색인과 검색
│   ├── ingest.py          # 인덱스 생성 CLI
│   └── server.py          # MCP 서버와 검색 도구
├── tests/                 # 파싱, 색인·검색, MCP 도구 테스트
├── .rag/qdrant/           # 생성된 로컬 벡터 DB
└── pyproject.toml         # 패키지와 의존성 정의`}</Code>
    </section>

    <section aria-labelledby="rag-trouble">
      <h3 id="rag-trouble">문제 해결</h3>
      <Table head={['증상', '확인할 것']} rows={errors} />
    </section>

    <section aria-labelledby="rag-limits">
      <h3 id="rag-limits">현재 제한 사항</h3>
      <ul>{limits.map((item) => <li key={item}>{item}</li>)}</ul>
    </section>

    <section aria-labelledby="rag-privacy">
      <h3 id="rag-privacy">개인정보와 데이터 범위</h3>
      <p>문서 파싱, 임베딩 저장, 질의 임베딩, 벡터 검색은 모두 로컬에서 수행되며, 최초 모델 설치 때만 외부 모델 저장소에 접근할 수 있습니다. <code>data/raw</code>의 원문과 <code>.rag/qdrant</code>의 벡터·메타데이터에는 원문 내용이 들어 있으므로, 원문이나 벡터 DB를 저장소에 포함할지는 문서의 저작권과 공개 범위를 고려해 정하세요.</p>
    </section>
  </article>;
}
