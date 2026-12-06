// 대시보드 화면에서 쓰는 정적 데이터와 계산 함수입니다.

// 대한민국 공휴일(대체공휴일 포함) 2026~2027. 임시공휴일은 포함되지 않으므로 해마다 갱신이 필요합니다.
export const holidays: { date: string; name: string }[] = [
  { date: '2026-01-01', name: '신정' }, { date: '2026-02-16', name: '설날 연휴' }, { date: '2026-02-17', name: '설날' },
  { date: '2026-02-18', name: '설날 연휴' }, { date: '2026-03-02', name: '삼일절 대체공휴일' }, { date: '2026-05-01', name: '노동절' },
  { date: '2026-05-05', name: '어린이날' }, { date: '2026-05-25', name: '부처님오신날 대체공휴일' }, { date: '2026-06-03', name: '지방선거일' },
  { date: '2026-06-06', name: '현충일' }, { date: '2026-08-17', name: '광복절 대체공휴일' }, { date: '2026-09-24', name: '추석 연휴' },
  { date: '2026-09-25', name: '추석' }, { date: '2026-09-26', name: '추석 연휴' }, { date: '2026-10-05', name: '개천절 대체공휴일' },
  { date: '2026-10-09', name: '한글날' }, { date: '2026-12-25', name: '성탄절' },
  { date: '2027-01-01', name: '신정' }, { date: '2027-02-05', name: '설날 연휴' }, { date: '2027-02-06', name: '설날' },
  { date: '2027-02-07', name: '설날 연휴' }, { date: '2027-02-08', name: '설날 대체공휴일' }, { date: '2027-03-01', name: '삼일절' },
  { date: '2027-05-01', name: '노동절' }, { date: '2027-05-05', name: '어린이날' }, { date: '2027-05-13', name: '부처님오신날' },
  { date: '2027-06-06', name: '현충일' }, { date: '2027-08-16', name: '광복절 대체공휴일' }, { date: '2027-09-14', name: '추석 연휴' },
  { date: '2027-09-15', name: '추석' }, { date: '2027-09-16', name: '추석 연휴' }, { date: '2027-10-04', name: '개천절 대체공휴일' },
  { date: '2027-10-11', name: '한글날 대체공휴일' }, { date: '2027-12-27', name: '성탄절 대체공휴일' },
];

// 서울 기준 오늘 날짜(YYYY-MM-DD)입니다.
export function seoulToday(now: Date) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(now);
}

export function nextHoliday(now: Date) {
  const today = seoulToday(now);
  const found = holidays.find((holiday) => holiday.date >= today);
  if (!found) return null;
  const days = Math.round((Date.parse(`${found.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return { ...found, days };
}

const SYNODIC = 29.530588853;
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const phases = [
  { name: '삭', emoji: '🌑' }, { name: '초승달', emoji: '🌒' }, { name: '상현달', emoji: '🌓' }, { name: '차오르는 달', emoji: '🌔' },
  { name: '보름달', emoji: '🌕' }, { name: '기우는 달', emoji: '🌖' }, { name: '하현달', emoji: '🌗' }, { name: '그믐달', emoji: '🌘' },
];

// 평균 삭망월로 계산한 근사값이라 실제 위상과 하루 안팎 차이가 날 수 있습니다.
export function moonPhase(now: Date) {
  const age = (((now.getTime() - NEW_MOON) / 86400000) % SYNODIC + SYNODIC) % SYNODIC;
  const fraction = age / SYNODIC;
  const phase = phases[Math.round(fraction * 8) % 8];
  return { ...phase, age, illumination: Math.round(((1 - Math.cos(2 * Math.PI * fraction)) / 2) * 100) };
}

export const zones = [
  { label: 'UTC', zone: 'UTC' }, { label: '뉴욕', zone: 'America/New_York' }, { label: '도쿄', zone: 'Asia/Tokyo' },
];

// 서울 기준 오늘이 속한 달의 달력 칸(앞쪽 빈 칸은 null)입니다. 일요일부터 시작합니다.
export function monthGrid(now: Date) {
  const [year, month, day] = seoulToday(now).split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const names = new Map(holidays.map((holiday) => [holiday.date, holiday.name]));
  const cells = [...Array(first).fill(null), ...Array.from({ length }, (_, index) => {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`;
    return { day: index + 1, weekday: (first + index) % 7, today: index + 1 === day, holiday: names.get(date) ?? null };
  })];
  return { year, month, cells };
}

// 오늘 이후(오늘 포함) 공휴일 몇 건을 날짜 앞쪽부터 돌려줍니다.
export function upcomingHolidays(now: Date, count: number) {
  const today = seoulToday(now);
  return holidays.filter((holiday) => holiday.date >= today).slice(0, count).map((holiday) => {
    const [, month, day] = holiday.date.split('-').map(Number);
    const days = Math.round((Date.parse(`${holiday.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    return { ...holiday, month, day, days };
  });
}
