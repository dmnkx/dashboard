import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { LiveBoard } from './LiveBoard';
import { NotificationsPanel } from './NotificationsPanel';
import { DownloadPanel } from './DownloadPanel';
import { WhiteboardPanel } from './WhiteboardPanel';
import {
  ArrowUpRight, BookMarked, BriefcaseBusiness, ChevronDown, Download, Gauge, GitBranch, GitFork, House, KeyRound, ListTodo, LogOut, Newspaper, RefreshCw, Search, Server,
  ShieldCheck, Package, Zap, StickyNote, KeySquare, Globe, FolderGit2, CalendarDays, Images, Grid3x3, DatabaseZap, SquareArrowOutUpRight, Terminal, Network, UserRound, CloudSun, Activity, Plane, MonitorPlay, Bell, PenTool, Sun, Moon, type LucideIcon,
} from 'lucide-react';
import { applyThemeMode, readThemeMode, saveThemeMode, type ThemeMode } from './theme';
import { CommandPalette, isPaletteShortcut, paletteShortcut, type PaletteCommand } from './CommandPalette';
import { favoriteRepositories, GitHubPanel, profileUrl } from './GitHubPanel';
import { EasypadPanel } from './EasypadPanel';
import { HomebrewPanel, type HomebrewTool } from './HomebrewPanel';
import { LoadtestPanel } from './LoadtestPanel';
import { MyipPanel } from './MyipPanel';
import { AlbumPanel } from './AlbumPanel';
import { DubcalPanel } from './DubcalPanel';
import { IsegyeidolRagPanel } from './IsegyeidolRagPanel';
import { ProjectsPanel, type ProjectItem } from './ProjectsPanel';
import { SudokuPanel } from './SudokuPanel';
import { SsshPanel } from './SsshPanel';
import { NewsPanel, type NewsSnapshot } from './NewsPanel';
import { AboutPanel } from './AboutPanel';
import { TechNewsPanel, techSources, type TechKind, type TechSnapshot } from './TechNewsPanel';
import { SkyPanel, type SkySnapshot } from './SkyPanel';
import { ActivityPanel, type ActivitySnapshot } from './ActivityPanel';
import { HistoryPanel } from './HistoryPanel';
import { OpsPanel } from './OpsPanel';
import { WeatherPanel, describeWeather, type WeatherSnapshot } from './WeatherPanel';
import { WelcomePanel } from './WelcomePanel';
import { PortfolioPanel, type PortfolioItem } from './PortfolioPanel';
import { TodoistPanel, type TodoistSnapshot } from './TodoistPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import './shadcn.css';
import './style.css';
import './light.css';
import './eink.css';

type Usage = { used: number; total: number };
type Service = 'postgresql' | 'proxy' | 'portainer';
type AdminUrls = Partial<Record<Exclude<Service, 'postgresql'>, string | null>>;
type AdminSession = {
  expiresIn: number;
  serviceHost: string | null;
  adminUrls: AdminUrls & { cockpit?: string | null };
};
type Metrics = {
  cpu: number | null;
  memory: Usage;
  disk: Usage;
};
type ServerStatus = {
  publicIp?: string | null;
  uptime: number;
  services: Record<Service, boolean>;
};

const serviceList = [
  { id: 'postgresql', name: 'PostgreSQL' },
  { id: 'proxy', name: 'Nginx Proxy Manager', scheme: 'http', port: 81, keywords: ['엔진엑스', '프록시', 'npm'] },
  { id: 'portainer', name: 'Portainer', scheme: 'https', port: 9443, keywords: ['포테이너', '도커', 'docker'] },
] as const;
type ManagedService = Extract<(typeof serviceList)[number], { port: number }>;
const managedServices = serviceList.filter((service): service is ManagedService => 'port' in service);
const serviceUrl = (admin: AdminSession, service: ManagedService) =>
  admin.adminUrls[service.id] ?? `${service.scheme}://${admin.serviceHost ?? window.location.hostname}:${service.port}/`;
const dashboardRepositoryUrl = 'https://github.com/dmnkx/dashboard';
const openExternal = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
const metricsRefreshSeconds = 5;
const statusRefreshSeconds = 60;
const todoistRefreshSeconds = 60;
const newsRefreshSeconds = 600;
const weatherRefreshSeconds = 600;
const activityRefreshSeconds = 600;
const skyRefreshSeconds = 15;
const numbers = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const percentages = new Intl.NumberFormat('ko-KR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat('ko-KR', { timeStyle: 'medium' });
const gib = (bytes: number) => `${numbers.format(bytes / 1024 ** 3)} GiB`;

function formatUptime(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours >= 24 ? `${Math.floor(hours / 24)}일 ${hours % 24}시간` : `${hours}시간 ${minutes}분`;
}

function Metric({ label, percent, detail }: { label: string; percent: number | null; detail?: string }) {
  return <div className="top-metric" title={detail}>
    <dt>{label}</dt>
    <dd>{percent === null ? '—' : percentages.format(percent / 100)}</dd>
  </div>;
}

type ExchangeRate = { value: number; change: number; changePercent: number | null; asOf: string; stale: boolean };

function ExchangeRateStatus() {
  const [rate, setRate] = useState<ExchangeRate | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = () => fetch('/api/market', { signal: controller.signal, cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (body?.usdkrw) setRate(body.usdkrw); })
      .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 3600_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  if (!rate) return null;
  const arrow = rate.change > 0 ? '▲' : rate.change < 0 ? '▼' : '';
  const title = `원/달러 환율 · 유럽중앙은행 기준환율(하루 1회 고시) · ${rate.asOf} 기준${rate.stale ? ' · 갱신 지연' : ''}`;
  return <a className="vsc-status-item status-keep" title={title} target="_blank" rel="noreferrer"
    href="https://stock.naver.com/marketindex/exchange/FX_USDKRW/price">
    <span className="status-long">USD/KRW </span><span className="status-short">$</span><strong>{rate.value.toLocaleString('ko-KR', { minimumFractionDigits: 2 })}</strong>
    {arrow && <span className="status-rate-change">{arrow}{Math.abs(rate.change).toFixed(2)}</span>}
  </a>;
}

function WeatherStatus({ navigate, path }: { navigate: Navigate; path: DashboardPath }) {
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = () => fetch('/api/weather', { signal: controller.signal, cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (body?.available) setWeather(body); })
      .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, weatherRefreshSeconds * 1000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  const current = weather?.current;
  if (!current) return null;
  const { label, icon: Icon } = describeWeather(current.code);
  return <ViewLink destination="/weather" current={path} navigate={navigate} className="vsc-status-item status-keep">
    <Icon size={15} aria-hidden="true" /><span className="status-long">서울 </span><strong>{Math.round(current.temp)}°</strong>
    <span className="status-rate-change">{label}{weather.stale ? ' · 지연' : ''}</span>
  </ViewLink>;
}

function useRefresh<T>(endpoint: string, authenticated = false) {
  const [snapshot, setSnapshot] = useState<T | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
        const response = await fetch(endpoint, { signal, cache: 'no-store' });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw new Error(typeof body?.detail === 'string' ? body.detail : `HTTP ${response.status}`);
        }
        const next: T = await response.json();
        if (controller.signal.aborted) return;
        setSnapshot(next);
        setUpdated(new Date());
        setError(false);
        setErrorMessage(null);
      } catch (reason) {
        if (controller.signal.aborted) return;
        setError(true);
        // fetch가 TypeError를 던지면 네트워크 문제(오프라인 등)라 브라우저 영문 메시지 대신 안내 문구를 씁니다.
        setErrorMessage(reason instanceof TypeError ? '서버에 연결할 수 없습니다. 네트워크 연결을 확인하세요.'
          : reason instanceof Error && !reason.message.startsWith('HTTP') && reason.name !== 'TimeoutError'
            ? reason.message : null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, refresh, authenticated]);

  const requestRefresh = useCallback(() => setRefresh((value) => value + 1), []);
  return { snapshot, updated, error, errorMessage, loading, refresh, requestRefresh };
}

function RefreshButton({ label, seconds, cycle, circular = false }: {
  label: string;
  seconds: number;
  cycle: ReturnType<typeof useRefresh<unknown>>;
  circular?: boolean;
}) {
  return <Button className={circular ? 'refresh-button refresh-button-circle' : 'refresh-button'}
    variant="outline" size={circular ? 'icon' : 'default'} type="button" onClick={cycle.requestRefresh}
    disabled={cycle.loading} aria-label={label} aria-busy={cycle.loading} title={circular ? label : undefined}>
    <RefreshCw size={14} aria-hidden="true" />
    {circular ? (
      <svg className="refresh-ring" viewBox="0 0 32 32" aria-hidden="true">
        <circle className="refresh-ring-track" cx="16" cy="16" r="13" />
        <circle key={cycle.refresh} cx="16" cy="16" r="13" pathLength={1}
          className={cycle.loading ? 'refresh-ring-fill' : 'refresh-ring-fill refresh-ring-countdown'}
          style={{ animationDuration: `${seconds}s` }} onAnimationEnd={cycle.requestRefresh} />
      </svg>
    ) : <>
      {cycle.loading ? '갱신 중' : label}
      <span className="refresh-track" aria-hidden="true">
        {cycle.loading ? <span className="refresh-fill" /> : (
          <span key={cycle.refresh} className="refresh-fill refresh-countdown"
            style={{ animationDuration: `${seconds}s` }} onAnimationEnd={cycle.requestRefresh} />
        )}
      </span>
    </>}
  </Button>;
}

const dashboardViews = {
  '/': { label: '홈', icon: House, keywords: ['home', '시작'] },
  '/about': { label: '이력', icon: UserRound, keywords: ['about', '이력', '이력서', '경력', '기술', '스택', 'resume', 'skills', '소개'] },
  '/projects': { label: '프로젝트', icon: FolderGit2, keywords: ['project', '프로젝트', '앱', '소개', 'github'] },
  '/projects/dubcal': { label: 'dubCal', icon: CalendarDays, keywords: ['달력', '캘린더', 'calendar', '위젯', 'windows', 'rust', 'google'] },
  '/projects/album': { label: '앨범', icon: Images, keywords: ['album', 'flutter', '사진', '갤러리', 'album-fl'] },
  '/projects/sudoku': { label: '스도쿠', icon: Grid3x3, keywords: ['sudoku', '게임', '퍼즐', 'sudoku-web'] },
  '/projects/isegyeidol-rag': { label: '이세계아이돌 RAG', icon: DatabaseZap, keywords: ['rag', 'mcp', '검색', 'qdrant', '임베딩', 'isegyeidol', 'codex'] },
  '/homebrew': { label: 'Homebrew', icon: Package, keywords: ['brew', '홈브류', '설치', '다운로드', '매뉴얼', 'cli'] },
  '/homebrew/loadtest': { label: 'loadtest', icon: Zap, keywords: ['부하', '부하테스트', '로드테스트', 'load test', 'brew', '설치'] },
  '/homebrew/easypad': { label: 'EasyPad', icon: StickyNote, keywords: ['메모장', 'notepad', 'markdown', '마크다운', 'brew', '설치', 'mac'] },
  '/homebrew/sssh': { label: 'sssh', icon: KeySquare, keywords: ['ssh', '접속', 'config', 'brew', '설치'] },
  '/homebrew/myip': { label: 'myip', icon: Globe, keywords: ['ip', '아이피', '공인', 'brew', '설치'] },
  '/ops': { label: '운영 구조', icon: Network, keywords: ['ops', '운영', '구조', '아키텍처', 'architecture', 'docker', '인프라', '배포'] },
  '/status': { label: '서버 상태', icon: Gauge, keywords: ['status', '서비스', '상태'] },
  '/activity': { label: '활동', icon: Activity, keywords: ['activity', '활동', '커밋', 'commit', '이슈', 'issue', 'pr', '피드', 'github'] },
  '/notifications': { label: '알림', icon: Bell, keywords: ['notification', 'push', '푸시', '알림', '환율', '비', '눈', '예보'] },
  '/todoist': { label: '할 일', icon: ListTodo, keywords: ['todoist', '투두', '할일', 'todo'] },
  '/weather': { label: '날씨', icon: CloudSun, keywords: ['weather', '날씨', '기온', '비', '미세먼지', '서울', '예보'] },
  '/sky': { label: '하늘', icon: Plane, keywords: ['sky', '하늘', '항공기', '비행기', '지진', 'iss', '우주', '오로라', '지자기', 'aurora', 'earthquake'] },
  '/download': { label: '미디어 다운로드', icon: Download, keywords: ['download', '다운로드', '미디어', '동영상', '이미지', '인스타', '유튜브', 'instagram', 'youtube', 'twitter', 'x', '저장'] },
  '/whiteboard': { label: '그림판', icon: PenTool, keywords: ['whiteboard', '그림판', '화이트보드', '그림', '낙서', '펜', '드로잉', 'draw', 'paint'] },
  '/github': { label: 'GitHub', icon: GitFork, keywords: ['깃허브', '프로필'] },
  '/news': { label: '최신뉴스', icon: Newspaper, keywords: ['geeknews', '긱뉴스', '뉴스', 'rss', 'news'] },
  '/portfolio': { label: '포트폴리오', icon: BriefcaseBusiness, keywords: ['portfolio', 'stat', '프로젝트', '이력'] },
};
type DashboardPath = keyof typeof dashboardViews;
// 사이드바 묶음입니다. 활동 막대·상단 탭·명령 팔레트는 dashboardViews의 키 순서를 따르므로 두 곳의 순서를 맞춰 둡니다.
// OTP 관리자 인증 후에만 메뉴와 화면에 나오는 화면입니다.
const adminOnlyViews: DashboardPath[] = ['/activity', '/notifications'];
const menuSections: { title: string; paths: DashboardPath[] }[] = [
  { title: '소개', paths: ['/', '/about'] },
  { title: '만든 것', paths: ['/projects', '/homebrew'] },
  { title: '운영', paths: ['/ops', '/status', '/activity', '/notifications', '/todoist'] },
  { title: '더 보기', paths: ['/weather', '/sky', '/download', '/whiteboard', '/github', '/news'] },
];
// 하위 메뉴를 가진 그룹입니다. '/그룹/이름' 형태의 화면은 그룹 아래에 묶여 표시됩니다.
const viewGroups: DashboardPath[] = ['/homebrew', '/projects'];
const parentOf = (path: DashboardPath) => viewGroups.find((group) => path.startsWith(`${group}/`)) ?? null;
const projectItems: ProjectItem[] = [
  { path: '/projects/dubcal', name: 'dubCal', summary: 'Windows 바탕화면에 붙여 쓰는 월간 달력 위젯. Google 캘린더를 조회하고 날짜를 더블클릭해 일정을 추가·수정합니다.', stack: 'Rust · Windows · Google Calendar API' },
  { path: '/projects/album', name: '앨범', summary: '갤러리에서 고른 사진을 앱 안으로 복사해 보관하는 앨범 앱. 원본을 지워도 앱의 사진은 남습니다.', stack: 'Flutter · iOS / Android / Web' },
  { path: '/projects/sudoku', name: '스도쿠', summary: '난이도 3단계, 즉시 오답 표시, 타이머를 갖춘 반응형 스도쿠 웹 게임. 바로 플레이할 수 있습니다.', stack: 'HTML · CSS · JavaScript' },
  { path: '/projects/isegyeidol-rag', name: '이세계아이돌 RAG MCP', summary: '로컬 문서를 의미 기반으로 검색하는 읽기 전용 MCP 서버. Codex가 근거 문서를 찾아 답하게 합니다.', stack: 'Python · Qdrant · sentence-transformers · MCP' },
];
const homebrewTools: HomebrewTool[] = [
  { path: '/homebrew/loadtest', name: 'loadtest', summary: '지정한 URL을 한꺼번에/일정한 동시 수로/일정한 속도로 호출하는 Rust 부하 테스트 CLI', install: 'brew tap dmnkx/loadtest\nbrew trust dmnkx/loadtest\nbrew install loadtest' },
  { path: '/homebrew/easypad', name: 'EasyPad', summary: 'Windows 11 메모장을 macOS용으로 다시 만든 텍스트 편집기 (탭, 세션 유지, Markdown 서식)', install: 'brew tap dmnkx/easypad\nbrew trust dmnkx/easypad\nbrew install easypad' },
  { path: '/homebrew/sssh', name: 'sssh', summary: '~/.ssh/config의 Host 별명을 골라 접속하고 호스트 블록을 관리하는 CLI', install: 'brew tap dmnkx/sssh\nbrew trust dmnkx/sssh\nbrew install sssh' },
  { path: '/homebrew/myip', name: 'myip', summary: '로컬 IPv4와 공인 IPv4를 출력하는 작은 CLI', install: 'brew tap dmnkx/myip\nbrew trust dmnkx/myip\nbrew install myip' },
];
type Navigate = (event: MouseEvent<HTMLAnchorElement>, path: DashboardPath) => void;
type Go = (path: DashboardPath) => void;

function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>(readThemeMode);
  const next: ThemeMode = mode === 'dark' ? 'light' : 'dark';
  const label = next === 'light' ? '라이트 모드로 전환' : '다크 모드로 전환';
  return <Button type="button" variant="outline" size="sm" className="theme-toggle" aria-label={label} title={label}
    onClick={() => { saveThemeMode(next); setMode(next); }}>
    {mode === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
  </Button>;
}

function Brand({ navigate }: { navigate: Navigate }) {
  return <a className="dashboard-brand" href="/" onClick={(event) => navigate(event, '/')}>
    <img className="mark" src="/favicon.svg" alt="" width="26" height="26" /><span>DMNKX</span>
  </a>;
}

type DashboardMenuItem = { label: string; icon: LucideIcon } & (
  { path: DashboardPath; href?: never } | { path?: never; href: string }
);

function ViewLink({ destination, current, navigate, className, children }: {
  destination: DashboardPath;
  current: DashboardPath;
  navigate: Navigate;
  className: string;
  children: ReactNode;
}) {
  return <a className={className} href={destination} aria-current={destination === current ? 'page' : undefined}
    onClick={(event) => navigate(event, destination)}>{children}</a>;
}

function DashboardLayout({ admin, account, onAccount, path, navigate, go }: {
  admin: AdminSession | null;
  account: ReactNode;
  onAccount: () => void;
  path: DashboardPath;
  navigate: Navigate;
  go: Go;
}) {
  const metrics = useRefresh<Metrics>('/api/metrics');
  const install = useInstallPrompt();
  const portfolio = useRefresh<{ items: PortfolioItem[] }>('/api/portfolio');
  const portfolioItems = portfolio.snapshot?.items ?? null;
  const readPortfolioId = () => new URLSearchParams(window.location.search).get('p');
  const [portfolioId, setPortfolioId] = useState(readPortfolioId);

  useEffect(() => {
    const onPopState = () => setPortfolioId(readPortfolioId());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const openPortfolio = (id: string) => {
    window.history.pushState(null, '', `/portfolio?p=${encodeURIComponent(id)}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const [statusRefreshSignal, setStatusRefreshSignal] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // 좁은 화면에서 탭 줄이 넘쳐도 현재 화면의 탭이 보이게 합니다.
  useEffect(() => {
    document.querySelector('.vsc-tab[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [path]);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!isPaletteShortcut(event)) return;
      const otherDialog = document.querySelector('dialog[open]:not(.palette)');
      if (otherDialog) return;
      event.preventDefault();
      setPaletteOpen((open) => !open);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const ratio = (usage?: Usage) => usage?.total ? 100 * usage.used / usage.total : null;
  const capacity = (usage?: Usage) => usage && `${gib(usage.used)} / ${gib(usage.total)}`;
  const cockpitUrl = admin?.adminUrls.cockpit;
  const paths = (Object.keys(dashboardViews) as DashboardPath[]).filter((destination) => admin || !adminOnlyViews.includes(destination));
  const topPaths = paths.filter((destination) => parentOf(destination) === null);
  const activityCurrent = parentOf(path) ?? path;
  const externalMenu: DashboardMenuItem[] = cockpitUrl
    ? [{ href: cockpitUrl, label: 'Cockpit 관리 화면', icon: Terminal }] : [];
  const { icon: ViewIcon, label: viewLabel } = dashboardViews[path];
  const requestMetricsRefresh = metrics.requestRefresh;

  const commands: PaletteCommand[] = [
    ...(install ? [{
      id: 'action:install', group: '동작', icon: Download, label: '앱 설치',
      keywords: ['pwa', '설치', 'install', '홈 화면'], run: () => { void install(); },
    }] : []),
    { id: 'view:/dashboard', group: '화면', icon: MonitorPlay, label: '대시보드 화면으로 이동',
      keywords: ['대시보드', 'dashboard', '시계', '전체 화면', '모니터', '상시'], run: () => window.location.assign('/dashboard') },
    ...paths.map((destination) => {
      const view = dashboardViews[destination];
      return {
        id: `view:${destination}`, group: '화면', icon: view.icon, label: `${view.label} 화면으로 이동`,
        keywords: [view.label, ...view.keywords], run: () => go(destination),
      };
    }),
    { id: 'action:metrics', group: '동작', icon: RefreshCw, label: '리소스 새로고침',
      keywords: ['cpu', '메모리', '디스크', 'refresh'], run: requestMetricsRefresh },
    { id: 'action:status', group: '동작', icon: RefreshCw, label: '서버 상태 새로고침',
      keywords: ['서비스', 'refresh'], run: () => { go('/status'); setStatusRefreshSignal((value) => value + 1); } },
    admin
      ? { id: 'action:logout', group: '동작', icon: LogOut, label: '관리자 로그아웃', keywords: ['logout', '로그아웃'], run: onAccount }
      : { id: 'action:login', group: '동작', icon: KeyRound, label: 'OTP 관리자 인증', keywords: ['otp', 'login', '로그인'], run: onAccount },
    ...(admin ? [
      ...managedServices.map((service) => ({
        id: `admin:${service.id}`, group: '관리 화면', icon: SquareArrowOutUpRight, label: `${service.name} 열기`,
        keywords: [...service.keywords, '관리'], run: () => openExternal(serviceUrl(admin, service)),
      })),
      ...(cockpitUrl ? [{
        id: 'admin:cockpit', group: '관리 화면', icon: Terminal, label: 'Cockpit 열기',
        keywords: ['콕핏', '터미널', 'terminal', '관리'], run: () => openExternal(cockpitUrl),
      }] : []),
    ] : []),
    ...(portfolioItems ?? []).map((item) => ({
      id: `portfolio:${item.id}`, group: '포트폴리오', icon: BriefcaseBusiness, label: item.label,
      keywords: [item.desc, item.group, '포트폴리오'], run: () => openPortfolio(item.id),
    })),
    { id: 'github:profile', group: 'GitHub', icon: GitFork, label: 'GitHub 프로필 열기',
      keywords: ['깃허브', 'dmnkx'], run: () => openExternal(profileUrl) },
    { id: 'github:dashboard', group: 'GitHub', icon: GitBranch, label: 'dmnkx/dashboard',
      keywords: ['대시보드', '저장소'], run: () => openExternal(dashboardRepositoryUrl) },
    ...favoriteRepositories.map((name) => ({
      id: `github:${name}`, group: 'GitHub', icon: BookMarked, label: name,
      keywords: ['저장소', 'repo'], run: () => openExternal(`${profileUrl}/${name}`),
    })),
  ];

  return <div className="vsc-shell">
    <header className="vsc-titlebar">
      <div className="vsc-titlebar-brand">
        <Brand navigate={navigate} />
        <a className="vsc-board-link" href="/dashboard" title="상시 표시용 대시보드 화면"><MonitorPlay size={15} aria-hidden="true" /><span>대시보드</span></a>
      </div>
      <button type="button" className="vsc-command-center" onClick={() => setPaletteOpen(true)}
        aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K Control+Shift+P F1"
        aria-label={`명령 팔레트 열기 (${paletteShortcut}), 현재 화면: ${viewLabel}`}>
        <Search size={16} aria-hidden="true" />
        <span className="vsc-command-center-text">dmnkx — {viewLabel}</span>
        <kbd className="vsc-command-center-key">{paletteShortcut}</kbd>
      </button>
      <div className="vsc-titlebar-actions"><ThemeToggle />{account}</div>
    </header>

    <nav className="vsc-activitybar" aria-label="액티비티 바">
      {topPaths.map((destination) => {
        const { icon: Icon, label } = dashboardViews[destination];
        return <ViewLink key={destination} destination={destination} current={activityCurrent} navigate={navigate}
          className="vsc-activity-item"><Icon size={26} strokeWidth={1.5} aria-label={label} /></ViewLink>;
      })}
      {externalMenu.map(({ href, label, icon: Icon }) => (
        <a key={label} className="vsc-activity-item" href={href} target="_blank" rel="noreferrer" title={label}>
          <Icon size={26} strokeWidth={1.5} aria-label={label} />
        </a>
      ))}
    </nav>

    <aside className="vsc-sidebar" aria-labelledby="vsc-explorer-title">
      <h2 className="vsc-sidebar-title" id="vsc-explorer-title">탐색기</h2>
      {menuSections.map((section) => (
        <section className="vsc-tree-section" key={section.title}>
          <h3 className="vsc-tree-heading"><ChevronDown size={18} aria-hidden="true" />{section.title}</h3>
          <ul className="vsc-tree">
            {section.paths.filter((destination) => admin || !adminOnlyViews.includes(destination)).map((destination) => {
              const { icon: Icon, label } = dashboardViews[destination];
              return <li key={destination}>
                <ViewLink destination={destination} current={path} navigate={navigate} className="vsc-tree-item">
                  <Icon size={18} aria-hidden="true" /><span>{label}</span>
                </ViewLink>
                {viewGroups.includes(destination) && <ul className="vsc-tree vsc-tree-children" aria-label={`${label} 하위 메뉴`}>
                  {paths.filter((candidate) => parentOf(candidate) === destination).map((child) => {
                    const { icon: ChildIcon, label: childLabel } = dashboardViews[child];
                    return <li key={child}>
                      <ViewLink destination={child} current={path} navigate={navigate} className="vsc-tree-item">
                        <ChildIcon size={16} aria-hidden="true" /><span>{childLabel}</span>
                      </ViewLink>
                    </li>;
                  })}
                </ul>}
              </li>;
            })}
          </ul>
        </section>
      ))}
      {externalMenu.length > 0 && <section className="vsc-tree-section">
        <h3 className="vsc-tree-heading"><ChevronDown size={18} aria-hidden="true" />원격 관리</h3>
        <ul className="vsc-tree">
          {externalMenu.map(({ href, label, icon: Icon }) => <li key={label}>
            <a className="vsc-tree-item" href={href} target="_blank" rel="noreferrer">
              <Icon size={18} aria-hidden="true" /><span>{label}</span>
              <ArrowUpRight className="vsc-tree-external" size={13} aria-hidden="true" />
            </a>
          </li>)}
        </ul>
      </section>}
      <section className="vsc-tree-section">
        <h3 className="vsc-tree-heading"><ChevronDown size={18} aria-hidden="true" />포트폴리오</h3>
        <ul className="vsc-tree">
          <li>
            <ViewLink destination="/portfolio" current={path === '/portfolio' && portfolioId ? '/' : path} navigate={navigate} className="vsc-tree-item">
              <BriefcaseBusiness size={18} aria-hidden="true" /><span>전체 보기</span>
            </ViewLink>
          </li>
          {portfolioItems?.map((item) => <li key={item.id}>
            <a className="vsc-tree-item" href={`/portfolio?p=${encodeURIComponent(item.id)}`}
              aria-current={path === '/portfolio' && portfolioId === item.id ? 'page' : undefined}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                openPortfolio(item.id);
              }}>
              <BriefcaseBusiness size={18} aria-hidden="true" /><span>{item.label}</span>
            </a>
          </li>)}
        </ul>
      </section>
    </aside>

    <main className="vsc-editor">
      <div className="vsc-tabs" aria-label="열린 화면">
        {paths.filter((destination) => parentOf(destination) === null || destination === path).map((destination) => {
          const { icon: Icon, label } = dashboardViews[destination];
          return <ViewLink key={destination} destination={destination} current={path} navigate={navigate} className="vsc-tab">
            <Icon size={16} aria-hidden="true" /><span>{label}</span>
          </ViewLink>;
        })}
      </div>
      <div className="vsc-breadcrumb">
        <span>DMNKX</span><span aria-hidden="true">›</span>
        <h1 className="vsc-breadcrumb-current"><ViewIcon size={15} aria-hidden="true" />{viewLabel}</h1>
      </div>
      <div className={path === '/portfolio' ? 'vsc-content vsc-content-full' : path === '/whiteboard' ? 'vsc-content vsc-content-wb' : 'vsc-content'}>
        {path === '/status' && <StatusPanel admin={admin} refreshSignal={statusRefreshSignal} />}
        {path === '/github' && <GitHubPanel />}
        {path === '/todoist' && <TodoistView admin={admin} />}
        {path === '/news' && <NewsView />}
        {path === '/weather' && <WeatherView />}
        {path === '/sky' && <SkyView />}
        {path === '/activity' && (admin ? <ActivityView /> : <AdminOnlyNotice onLogin={onAccount} />)}
        {path === '/download' && <DownloadPanel key={admin ? 'admin' : 'demo'} admin={Boolean(admin)} />}
        {path === '/whiteboard' && <WhiteboardPanel />}
        {path === '/notifications' && (admin ? <NotificationsPanel /> : <AdminOnlyNotice onLogin={onAccount} />)}
        {path === '/homebrew' && <HomebrewPanel tools={homebrewTools}
          navigate={(event, destination) => navigate(event, destination as DashboardPath)} />}
        {path === '/homebrew/loadtest' && <LoadtestPanel />}
        {path === '/homebrew/easypad' && <EasypadPanel />}
        {path === '/homebrew/sssh' && <SsshPanel />}
        {path === '/homebrew/myip' && <MyipPanel />}
        {path === '/projects' && <ProjectsPanel projects={projectItems}
          navigate={(event, destination) => navigate(event, destination as DashboardPath)} />}
        {path === '/projects/dubcal' && <DubcalPanel />}
        {path === '/projects/album' && <AlbumPanel />}
        {path === '/projects/sudoku' && <SudokuPanel />}
        {path === '/projects/isegyeidol-rag' && <IsegyeidolRagPanel />}
        {path === '/portfolio' && <PortfolioPanel items={portfolioItems}
          error={portfolio.error ? portfolio.errorMessage ?? '포트폴리오 목록을 불러오지 못했습니다.' : null} />}
        {path === '/ops' && <OpsPanel />}
        {path === '/about' && <AboutPanel />}
        {path === '/' && <WelcomePanel projects={projectItems} tools={homebrewTools}
          navigate={(event, destination) => navigate(event, destination as DashboardPath)} />}
      </div>
    </main>

    <footer className="vsc-statusbar" aria-label="시스템 리소스 상태">
      <ViewLink destination="/status" current={path} navigate={navigate} className="vsc-status-remote">
        <Server size={15} aria-hidden="true" />MINIPC
      </ViewLink>
      <a className="vsc-status-item" href="https://github.com/dmnkx/dashboard" target="_blank" rel="noreferrer">
        <GitBranch size={15} aria-hidden="true" />main
      </a>
      <ExchangeRateStatus />
      <WeatherStatus navigate={navigate} path={path} />
      {admin && <span className="vsc-status-item"><ShieldCheck size={15} aria-hidden="true" />관리자</span>}
      <dl className="top-metrics" aria-label="시스템 리소스">
        <Metric label="CPU" percent={metrics.snapshot?.cpu ?? null} />
        <Metric label="메모리" percent={ratio(metrics.snapshot?.memory)} detail={capacity(metrics.snapshot?.memory)} />
        <Metric label="디스크" percent={ratio(metrics.snapshot?.disk)} detail={capacity(metrics.snapshot?.disk)} />
      </dl>
      {metrics.error && <span className="resource-error" role="status">리소스 갱신 실패</span>}
      <RefreshButton label="리소스 새로고침" seconds={metricsRefreshSeconds} cycle={metrics} circular />
    </footer>
    <CommandPalette open={paletteOpen} commands={commands} onClose={() => setPaletteOpen(false)} />
  </div>;
}

function GeekNewsView() {
  const news = useRefresh<NewsSnapshot>('/api/news');
  const message = news.error
    ? `${news.errorMessage ?? '피드를 불러오지 못했습니다.'}${news.updated ? ` · 마지막 응답 ${clock.format(news.updated)}` : ''}`
    : null;

  return <>
    <div className="heading">
      <p className="update" role="status">
        {news.snapshot ? `GeekNews 최신 글 ${news.snapshot.items.length}개` : news.loading ? '피드 확인 중' : ''}
      </p>
      <RefreshButton label="뉴스 새로고침" seconds={newsRefreshSeconds} cycle={news} />
    </div>
    <NewsPanel snapshot={news.snapshot} error={message} />
  </>;
}

function TechNewsView({ kind }: { kind: TechKind }) {
  const tech = useRefresh<TechSnapshot>(`/api/tech?source=${kind}`);
  const message = tech.error
    ? `${tech.errorMessage ?? '소식을 불러오지 못했습니다.'}${tech.updated ? ` · 마지막 응답 ${clock.format(tech.updated)}` : ''}`
    : null;
  return <>
    <div className="heading">
      <p className="update" role="status">{tech.snapshot?.available ? `${techSources[kind].label} ${tech.snapshot.items.length}개` : tech.loading ? '소식 확인 중' : ''}</p>
      <RefreshButton label="소식 새로고침" seconds={newsRefreshSeconds} cycle={tech} />
    </div>
    <TechNewsPanel kind={kind} snapshot={tech.snapshot} error={message} />
  </>;
}

const newsTabs: [string, string][] = [['geek', 'GeekNews'], ['hn', 'Hacker News'], ['blogs', '국내 기술 블로그'], ['security', '보안 취약점']];

function NewsView() {
  const [tab, setTab] = useState('geek');
  return <>
    <div className="history-ranges news-tabs" role="group" aria-label="소식 종류">
      {newsTabs.map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key}
        className={tab === key ? 'history-range history-range-active' : 'history-range'} onClick={() => setTab(key)}>{label}</button>)}
    </div>
    {tab === 'geek' ? <GeekNewsView /> : <TechNewsView key={tab} kind={tab as TechKind} />}
  </>;
}

function AdminOnlyNotice({ onLogin }: { onLogin: () => void }) {
  return <article className="manual-panel">
    <header>
      <h2>관리자 전용 화면</h2>
      <p>이 화면은 OTP 관리자 인증 후에만 볼 수 있습니다.</p>
    </header>
    <Button type="button" onClick={onLogin}><KeyRound size={14} aria-hidden="true" />OTP 인증</Button>
  </article>;
}

function ActivityView() {
  const activity = useRefresh<ActivitySnapshot>('/api/activity');
  const message = activity.error
    ? `${activity.errorMessage ?? '활동을 불러오지 못했습니다.'}${activity.updated ? ` · 마지막 응답 ${clock.format(activity.updated)}` : ''}`
    : null;
  return <>
    <div className="heading">
      <p className="update" role="status">{activity.snapshot?.available ? `최근 활동 ${activity.snapshot.items.length}건` : activity.loading ? '활동 확인 중' : ''}</p>
      <RefreshButton label="활동 새로고침" seconds={activityRefreshSeconds} cycle={activity} />
    </div>
    <ActivityPanel snapshot={activity.snapshot} error={message} />
  </>;
}

function SkyView() {
  const sky = useRefresh<SkySnapshot>('/api/sky');
  const message = sky.error
    ? `${sky.errorMessage ?? '하늘 정보를 불러오지 못했습니다.'}${sky.updated ? ` · 마지막 응답 ${clock.format(sky.updated)}` : ''}`
    : null;
  return <>
    <div className="heading">
      <p className="update" role="status">{sky.snapshot ? '하늘 실시간 정보' : sky.loading ? '하늘 확인 중' : ''}</p>
      <RefreshButton label="하늘 새로고침" seconds={skyRefreshSeconds} cycle={sky} />
    </div>
    <SkyPanel snapshot={sky.snapshot} error={message} />
  </>;
}

function WeatherView() {
  const weather = useRefresh<WeatherSnapshot>('/api/weather');
  const message = weather.error
    ? `${weather.errorMessage ?? '날씨를 불러오지 못했습니다.'}${weather.updated ? ` · 마지막 응답 ${clock.format(weather.updated)}` : ''}`
    : null;
  return <>
    <div className="heading">
      <p className="update" role="status">{weather.snapshot?.available ? '서울 7일 예보' : weather.loading ? '날씨 확인 중' : ''}</p>
      <RefreshButton label="날씨 새로고침" seconds={weatherRefreshSeconds} cycle={weather} />
    </div>
    <WeatherPanel snapshot={weather.snapshot} error={message} />
  </>;
}

function TodoistView({ admin }: { admin: AdminSession | null }) {
  const todoist = useRefresh<TodoistSnapshot>('/api/todoist/tasks', Boolean(admin));
  const message = todoist.error
    ? `${todoist.errorMessage ?? '할 일을 불러오지 못했습니다.'}${todoist.updated ? ` · 마지막 응답 ${clock.format(todoist.updated)}` : ''}`
    : null;
  // 관리자 세션이 바뀌면 이전 권한으로 받은 목록을 보여 주지 않습니다.
  const snapshot = todoist.snapshot && todoist.snapshot.admin === Boolean(admin) ? todoist.snapshot : null;

  return <>
    <div className="heading">
      <p className="update" role="status">
        {snapshot?.configured ? `할 일 ${snapshot.tasks.length}개` : todoist.loading ? '할 일 확인 중' : ''}
      </p>
      <RefreshButton label="할 일 새로고침" seconds={todoistRefreshSeconds} cycle={todoist} />
    </div>
    <TodoistPanel snapshot={snapshot} error={message} onChanged={todoist.requestRefresh} />
  </>;
}

const serverSpecs: [string, string][] = [
  ['모델', 'Chatreey T8'],
  ['CPU', 'Intel N100'],
  ['메모리', '16GB'],
  ['저장소', '1TB'],
];

function StatusPanel({ admin, refreshSignal }: { admin: AdminSession | null; refreshSignal: number }) {
  const status = useRefresh<ServerStatus>('/api/services', Boolean(admin));
  const handledSignal = useRef(refreshSignal);
  const requestStatusRefresh = status.requestRefresh;

  // 팔레트에서 새로고침을 요청했을 때만 다시 불러옵니다. 화면이 처음 열릴 때는 이미 불러오는 중입니다.
  useEffect(() => {
    if (refreshSignal === handledSignal.current) return;
    handledSignal.current = refreshSignal;
    requestStatusRefresh();
  }, [refreshSignal, requestStatusRefresh]);

  return <>
    <div className="heading">
      <div className="status-overview">
        <p className={status.error ? 'update resource-error' : 'update'} role="status">
          {status.error ? (status.updated ? `갱신 실패 · 마지막 응답 ${clock.format(status.updated)}` : '서버 상태를 불러오지 못했습니다.')
            : status.snapshot ? `가동 ${formatUptime(status.snapshot.uptime)}` : '서버 상태 확인 중'}
        </p>
        {admin && <dl className="top-metrics" aria-label="서버 공인 IP">
          <div className="top-metric public-ip">
            <dt>공인 IP</dt>
            <dd>{status.snapshot?.publicIp ?? '—'}</dd>
          </div>
        </dl>}
      </div>
      <RefreshButton label="서버 상태 새로고침" seconds={statusRefreshSeconds} cycle={status} />
    </div>
    <ul className={admin ? 'services services-admin' : 'services'} aria-label="서비스 연결 상태">
      {serviceList.map((service) => {
        const reachable = status.snapshot?.services[service.id];
        return <li key={service.id}>
          <strong className="service-name">{service.name}</strong>
          <Badge variant="outline" className={`connection ${reachable === true ? 'connected' : reachable === false ? 'offline' : ''}`}>
            <span className="dot" aria-hidden="true" />{reachable === undefined ? '확인 중' : reachable ? '정상' : '오프라인'}
          </Badge>
          {admin && 'port' in service && (
            <a className="service-link" href={serviceUrl(admin, service)}
              aria-label={`${service.name} 관리 화면`} target="_blank" rel="noreferrer">관리 화면</a>
          )}
        </li>;
      })}
    </ul>
    <HistoryPanel serviceNames={Object.fromEntries(serviceList.map((service) => [service.id, service.name]))} />
    <section className="server-spec" aria-labelledby="server-spec-title">
      <h3 id="server-spec-title">서버 스펙</h3>
      <dl>
        {serverSpecs.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  </>;
}

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// 브라우저가 PWA 설치를 제안할 수 있을 때만 설치 함수를 돌려줍니다(Chrome·Edge 등).
function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => setPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!promptEvent) return null;
  return async () => {
    await promptEvent.prompt();
    await promptEvent.userChoice.catch(() => undefined);
    setPromptEvent(null);
  };
}

function readDashboardPath(): DashboardPath {
  const raw = window.location.pathname.replace(/\/$/, '');
  const pathname = raw === '/loadtest' ? '/homebrew/loadtest' : raw;
  return Object.hasOwn(dashboardViews, pathname) ? pathname as DashboardPath : '/';
}

function App() {
  const [path, setPath] = useState(readDashboardPath);
  const [admin, setAdmin] = useState<AdminSession | null>(null);
  const [authenticating, setAuthenticating] = useState(true);
  const [authError, setAuthError] = useState('');
  const [code, setCode] = useState('');
  const otpDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const onPopState = () => setPath(readDashboardPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title = path === '/' ? 'DMNKX' : `${dashboardViews[path].label} · DMNKX`;
  }, [path]);

  const go = useCallback<Go>((destination) => {
    if (window.location.pathname + window.location.search === destination) return;
    window.history.pushState(null, '', destination);
    setPath(destination);
    // 같은 화면 안의 하위 상태(예: 포트폴리오 상세)도 주소에 맞춰 바뀌게 알립니다.
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, []);

  const navigate: Navigate = (event, destination) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(destination);
  };

  useEffect(() => {
    let controller: AbortController;
    function loadSession() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      fetch('/api/config', { signal: request.signal })
        .then((response) => response.ok ? response.json() : null)
        .then((session) => { if (!request.signal.aborted) setAdmin(session); })
        .catch(() => { if (!request.signal.aborted) setAdmin(null); })
        .finally(() => { if (!request.signal.aborted) setAuthenticating(false); });
    }
    function restoreSession(event: PageTransitionEvent) {
      if (!event.persisted) return;
      setAdmin(null);
      setAuthenticating(true);
      loadSession();
    }
    loadSession();
    window.addEventListener('pageshow', restoreSession);
    return () => {
      controller.abort();
      window.removeEventListener('pageshow', restoreSession);
    };
  }, []);

  useEffect(() => {
    if (!admin) return;
    const timer = window.setTimeout(() => setAdmin(null), admin.expiresIn * 1000);
    return () => window.clearTimeout(timer);
  }, [admin]);

  function openOtpDialog() {
    if (!otpDialog.current?.open) otpDialog.current?.showModal();
  }

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthenticating(true);
    setAuthError('');
    try {
      const response = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const result = await response.json();
      if (!response.ok) {
        setAuthError(typeof result.detail === 'string' ? result.detail : 'OTP 인증에 실패했습니다.');
        return;
      }
      setAdmin(result);
      otpDialog.current?.close();
    } catch {
      setAuthError('서버에 연결하지 못했습니다. 다시 시도하세요.');
    } finally {
      setAuthenticating(false);
    }
  }

  async function endAdminSession() {
    setAuthenticating(true);
    setAuthError('');
    try {
      const response = await fetch('/api/admin/session', { method: 'DELETE' });
      if (!response.ok) throw new Error();
      setAdmin(null);
    } catch {
      setAuthError('로그아웃에 실패했습니다. 다시 시도하세요.');
    } finally {
      setAuthenticating(false);
    }
  }

  const onAccount = admin ? endAdminSession : openOtpDialog;
  const account = (
    <Button type="button" variant="outline" size="sm" disabled={authenticating}
      aria-label={admin ? '관리자 로그아웃' : 'OTP 관리자 인증'} onClick={onAccount}>
      {admin ? '로그아웃' : 'OTP'}
    </Button>
  );

  return <>
    <DashboardLayout admin={admin} account={account} onAccount={onAccount} path={path} navigate={navigate} go={go} />
    {admin && authError && <p className="resource-error" role="alert">{authError}</p>}
    <dialog ref={otpDialog} className="otp-dialog" aria-labelledby="otp-title"
      onClose={() => { setCode(''); setAuthError(''); }}>
      <form onSubmit={verifyOtp}>
        <h2 id="otp-title">관리자 인증</h2>
        <label htmlFor="otp-code">인증 앱의 6자리 코드</label>
        <input id="otp-code" type="text" inputMode="numeric" autoComplete="one-time-code"
          required pattern="[0-9]{6}" maxLength={6} value={code}
          onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ''))} />
        {authError && <p className="resource-error" role="alert">{authError}</p>}
        <div className="otp-actions">
          <Button type="button" variant="outline" onClick={() => otpDialog.current?.close()}>취소</Button>
          <Button type="submit" disabled={authenticating || code.length !== 6}>인증</Button>
        </div>
      </form>
    </dialog>
  </>;
}

const boardRoute = window.location.pathname.replace(/\/$/, '') === '/dashboard';
// 상시 표시용 대시보드 화면만 이북리더기용 회색조 테마(eink.css)를 씁니다. 다른 화면은 원래 컬러입니다.
if (boardRoute) document.documentElement.dataset.theme = 'eink';
applyThemeMode(readThemeMode()); // 라이트/다크 선택은 대시보드 화면에서도 같은 저장값을 씁니다
// /board: 메뉴 없이 그림판만 여는 단독 화면입니다. 새 창으로 열기와 주소 직접 접속에 씁니다.
const whiteboardRoute = window.location.pathname.replace(/\/$/, '') === '/board';
if (whiteboardRoute) document.title = '그림판 · DMNKX';
createRoot(document.getElementById('root')!).render(
  boardRoute ? <LiveBoard />
    : whiteboardRoute ? <main className="wb-standalone"><WhiteboardPanel standalone /></main>
    : <App />,
);

// PWA: HTTPS(또는 localhost)에서만 서비스 워커를 등록합니다. 데이터·인증 요청은 서비스 워커가 캐시하지 않습니다.
if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
