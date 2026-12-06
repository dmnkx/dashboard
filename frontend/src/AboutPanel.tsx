import { Mail } from 'lucide-react';

const skills: [string, string][] = [
  ['언어', 'Swift, Objective-C, Kotlin, Java, Dart, Python, Go, C#, JavaScript, PHP, Bash'],
  ['모바일', 'iOS, Android(Jetpack Compose), Flutter, Fastlane, Firebase'],
  ['백엔드·데이터', 'FastAPI, Spring Boot, MariaDB, RabbitMQ, MQTT, Pandas, NumPy, PyTorch, Transformers'],
  ['클라우드·DevOps', 'AWS(EC2, Elastic Beanstalk, Batch, Step Functions, EventBridge, CloudWatch), Pulumi, Jenkins, GitHub Actions, Docker, Git'],
  ['AI 자동화', 'n8n 파이프라인, Claude API, 키워드 추출·감정 분석 모델 적용'],
  ['분석', 'Looker Studio, Tableau'],
  ['환경', 'macOS, Windows, Ubuntu'],
];

const strengths: [string, string][] = [
  ['플랫폼 통합', 'XML 기반 Android 화면을 Jetpack Compose로 바꾸고, SwiftUI iOS와 Android 앱을 Flutter 단일 코드베이스로 통합했습니다. 두 플랫폼의 생명주기와 UI 방식 차이를 직접 다루며 네이티브 구조 이해를 넓혔습니다.'],
  ['개발부터 배포까지', 'CI/CD와 배포 자동화, AWS 인프라를 직접 설계해서 앱 개발자가 릴리즈 병목을 스스로 풀 수 있는 구조를 만들었습니다.'],
  ['AI를 개발에 활용', 'n8n으로 AI 자동화 파이프라인을 만들고, Claude API로 내부 도구를 개발합니다. 이 사이트도 Claude Code와 함께 이슈 단위로 만들고 운영합니다.'],
];

const experience: { title: string; role: string; items: string[] }[] = [
  {
    title: '커머스 회사 앱 개발 · DevOps', role: '현재 · 개발팀 1인 담당',
    items: [
      'iOS 앱 2개와 Android 앱 2개 개발·유지보수 (Swift, Kotlin, Dart)',
      'CI/CD 구축 (GitHub Actions, Jenkins)',
      'AWS Batch 구축 (Step Functions, EventBridge, CloudWatch, Pulumi)',
      '서버 이전 (Elastic Beanstalk → EC2, Spring Boot 2 → 3)과 백엔드 API 언어 전환 (Go → Python)',
      '내부용 AI 구축 (키워드 추출, 감정 분석, 생성형 AI)와 통계 유지보수',
      '엑셀 업무를 자동화하는 사내 윈도우 프로그램 (Python, Pandas, PyQt5)',
    ],
  },
  {
    title: '영상 관제 시스템 회사 윈도우 클라이언트 개발', role: '연구소 · 1인 담당',
    items: [
      'CCTV 모니터링 클라이언트 개발 (C#, WPF)',
      'API 구현 (Python, FastAPI)과 DB 설계·구축 (MariaDB)',
    ],
  },
  {
    title: '음식점 창업·운영', role: '5년',
    items: [
      '운영, 정산 관리, 마케팅을 직접 맡았습니다.',
      '불확실한 상황에서 버티는 것과 손절할 시점을 구분하는 판단력을 길렀고, 기능 우선순위와 기술 부채를 다루는 감각으로 이어지고 있습니다.',
    ],
  },
  {
    title: 'iOS 앱 개발', role: '2011년부터 · 파트장·팀장 경험',
    items: [
      '소개팅, 인테리어, 대화형 서비스, 중고 거래, 광고 리워드 등 다양한 앱 개발·유지보수 (한국·일본 서비스)',
      '회원 100만 명 이상, 100만 다운로드 규모 서비스 개발에 참여',
      'Objective-C ↔ Swift 전환, 다국어(약 15개 언어), 인앱 결제, 광고 SDK, 카카오링크 연동 등',
      '디자이너·기획자와 협업하며 개발팀을 이끈 경험',
    ],
  },
];

export function AboutPanel() {
  return <article className="manual-panel">
    <header>
      <h2>이력</h2>
      <p>2011년 iOS 개발자로 시작해 개발 경력 약 8년을 쌓았습니다. 앱 개발을 중심에 두고, 요식업 창업과 DevOps를 거치며 시야를 넓혔습니다.
        지금은 앱 개발에서 CI/CD, AWS 운영, AI 자동화까지 직접 맡고 있습니다.</p>
      <a className="dashboard-link" href="mailto:duefate@gmail.com"><Mail size={14} aria-hidden="true" />duefate@gmail.com</a>
    </header>

    <section aria-labelledby="about-strengths">
      <h3 id="about-strengths">강점</h3>
      <ul>
        {strengths.map(([name, text]) => <li key={name}><strong>{name}</strong>: {text}</li>)}
      </ul>
    </section>

    <section aria-labelledby="about-skills">
      <h3 id="about-skills">기술 스택</h3>
      <div className="manual-table-wrap">
        <table className="manual-table">
          <thead><tr><th>분야</th><th>기술</th></tr></thead>
          <tbody>{skills.map(([name, text]) => <tr key={name}><td><strong>{name}</strong></td><td>{text}</td></tr>)}</tbody>
        </table>
      </div>
    </section>

    <section aria-labelledby="about-experience">
      <h3 id="about-experience">주요 경험</h3>
      {experience.map((entry) => <div key={entry.title}>
        <h4>{entry.title} <small>{entry.role}</small></h4>
        <ul>{entry.items.map((item) => <li key={item}>{item}</li>)}</ul>
      </div>)}
    </section>

    <section aria-labelledby="about-cert">
      <h3 id="about-cert">자격증</h3>
      <ul><li>빅데이터분석기사 (2024년 12월 취득)</li></ul>
    </section>

    <section aria-labelledby="about-more">
      <h3 id="about-more">더 보기</h3>
      <p>직접 만든 앱과 도구는 <a href="/projects">프로젝트</a>와 <a href="/homebrew">Homebrew</a>에서,
        이 사이트를 운영하는 방식은 <a href="/ops">운영 구조</a>에서 볼 수 있습니다.</p>
    </section>
  </article>;
}
