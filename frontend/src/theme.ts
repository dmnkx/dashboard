// 라이트/다크 모드 선택. 값은 브라우저(localStorage)에 저장하며, 선택한 적이 없으면 다크입니다.
// /dashboard(이북리더기용 회색조 화면)는 사용하지 않습니다.
export type ThemeMode = 'dark' | 'light';
const KEY = 'dmnkx-theme-mode';
const themeColor: Record<ThemeMode, string> = { dark: '#181818', light: '#f3f3f3' };

export function readThemeMode(): ThemeMode {
  try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
}

export function applyThemeMode(mode: ThemeMode) {
  const root = document.documentElement;
  root.dataset.mode = mode;
  root.classList.toggle('dark', mode === 'dark'); // shadcn 변형(dark:)이 이 클래스를 봅니다
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor[mode]);
}

export function saveThemeMode(mode: ThemeMode) {
  try { localStorage.setItem(KEY, mode); } catch { /* 저장 불가 환경에서는 이번 방문에만 적용 */ }
  applyThemeMode(mode);
}
