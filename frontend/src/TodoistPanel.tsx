import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CalendarClock, Circle, CircleCheck, Eye, Flag, Repeat, Undo2 } from 'lucide-react';

export type TodoistTask = {
  id: string;
  content: string;
  description: string;
  priority: number;
  due: { date: string | null; string: string | null; isRecurring: boolean } | null;
  deadline: string | null;
  project: string | null;
  labels: string[];
  public: boolean;
  order: number;
};

export type TodoistSnapshot = {
  admin: boolean;
  configured: boolean;
  publicLabel: string;
  tasks: TodoistTask[];
};

const todoistAppUrl = 'https://app.todoist.com/app/today';
const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });

// Todoist의 우선순위는 4가 가장 높고(p1) 1이 보통(p4)입니다.
const priorityNames: Record<number, string> = { 4: '우선순위 1', 3: '우선순위 2', 2: '우선순위 3' };

function localDateKey(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

// 날짜만 있는 값(YYYY-MM-DD)은 시간대 변환 없이 그날로, 시각이 있는 값은 브라우저 시간대로 읽습니다.
function parseDue(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
}

function dueLabel(task: TodoistTask, today: string) {
  if (!task.due?.date) return null;
  const date = parseDue(task.due.date);
  const hasTime = task.due.date.length > 10;
  const day = localDateKey(date) === today ? '오늘' : dateFormat.format(date);
  return hasTime ? `${day} ${timeFormat.format(date)}` : day;
}

// Todoist와 같게, 시각이 지났어도 오늘 날짜면 지난 할 일로 보지 않습니다.
function isOverdue(task: TodoistTask, today: string) {
  return Boolean(task.due?.date) && localDateKey(parseDue(task.due!.date!)) < today;
}

function sortTasks(tasks: TodoistTask[]) {
  return [...tasks].sort((a, b) =>
    (a.due?.date ?? '').slice(0, 10).localeCompare((b.due?.date ?? '').slice(0, 10))
    || b.priority - a.priority
    || a.order - b.order);
}

export function TodoistPanel({ snapshot, error, onChanged }: {
  snapshot: TodoistSnapshot | null;
  error: string | null;
  onChanged: () => void;
}) {
  const [completed, setCompleted] = useState<TodoistTask[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const admin = snapshot?.admin ?? false;
  const wasAdmin = useRef(admin);

  // 관리자 세션이 끝나면 되돌리기 목록도 지웁니다.
  useEffect(() => {
    if (wasAdmin.current && !admin) setCompleted([]);
    wasAdmin.current = admin;
  }, [admin]);

  const change = useCallback(async (task: TodoistTask, action: 'close' | 'reopen') => {
    setPending(task.id);
    setActionError('');
    try {
      const response = await fetch(`/api/todoist/tasks/${encodeURIComponent(task.id)}/${action}`, { method: 'POST' });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(typeof result?.detail === 'string' ? result.detail : '요청을 처리하지 못했습니다.');
      }
      setCompleted((list) => action === 'close'
        ? [task, ...list.filter((item) => item.id !== task.id)]
        : list.filter((item) => item.id !== task.id));
      onChanged();
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : '요청을 처리하지 못했습니다.');
    } finally {
      setPending(null);
    }
  }, [onChanged]);

  if (!snapshot) {
    return <p className="update" role="status">{error ?? '할 일을 불러오는 중'}</p>;
  }

  if (!snapshot.configured) {
    return <section className="todoist-setup" aria-labelledby="todoist-setup-title">
      <h2 id="todoist-setup-title">Todoist가 연결되지 않았습니다</h2>
      <p>서버의 <code>dashboard-secrets</code> 볼륨에 Todoist API 토큰을 <code>todoist</code> 파일로 넣고 대시보드를 다시 시작하세요.
        토큰은 Todoist의 설정 → 연동 → 개발자 메뉴에서 확인할 수 있습니다.</p>
    </section>;
  }

  const today = localDateKey();
  const completedIds = new Set(completed.map((task) => task.id));
  const tasks = sortTasks(snapshot.tasks.filter((task) => !completedIds.has(task.id)));
  const overdue = tasks.filter((task) => isOverdue(task, today));
  const upcoming = tasks.filter((task) => !isOverdue(task, today));
  const groups = [
    { id: 'overdue', title: '지난 할 일', tasks: overdue },
    { id: 'today', title: '오늘', tasks: upcoming },
  ].filter((group) => group.tasks.length);

  const renderTask = (task: TodoistTask, done = false) => {
    const due = dueLabel(task, today);
    const priority = priorityNames[task.priority];
    const labels = task.labels.filter((label) => label !== snapshot.publicLabel);
    return <li key={task.id} className={done ? 'todoist-task todoist-task-done' : 'todoist-task'}>
      {admin ? (
        done ? <CircleCheck className="todoist-check-icon" size={20} aria-hidden="true" /> : (
          <button type="button" className={`todoist-check priority-${task.priority}`} disabled={pending !== null}
            aria-label={`${task.content} 완료`} aria-busy={pending === task.id} onClick={() => change(task, 'close')}>
            <Circle size={20} aria-hidden="true" />
            <CircleCheck size={20} aria-hidden="true" />
          </button>
        )
      ) : <Circle className={`todoist-check-icon priority-${task.priority}`} size={20} aria-hidden="true" />}
      <div className="todoist-body">
        <span className="todoist-content">{task.content}</span>
        {task.description && !done && <span className="todoist-description">{task.description}</span>}
        <span className="todoist-meta">
          {due && <span className={isOverdue(task, today) ? 'todoist-due todoist-overdue' : 'todoist-due'}>
            <CalendarClock size={13} aria-hidden="true" />{due}
          </span>}
          {task.due?.isRecurring && <span title={task.due.string ?? undefined}><Repeat size={13} aria-label="반복" /></span>}
          {task.deadline && <span>마감 {dateFormat.format(parseDue(task.deadline))}</span>}
          {priority && <span className={`priority-${task.priority}`}><Flag size={13} aria-hidden="true" />{priority}</span>}
          {labels.map((label) => <span key={label} className="todoist-label">@{label}</span>)}
          {admin && task.public && <span className="todoist-public"><Eye size={13} aria-hidden="true" />공개</span>}
          {task.project && <span className="todoist-project">{task.project}</span>}
        </span>
      </div>
      {done && (task.due?.isRecurring
        ? <span className="todoist-note">다음 반복으로 넘어감</span>
        : <button type="button" className="todoist-undo" disabled={pending !== null}
          onClick={() => change(task, 'reopen')} aria-label={`${task.content} 완료 취소`}>
          <Undo2 size={14} aria-hidden="true" />되돌리기
        </button>)}
    </li>;
  };

  return <div className="todoist-panel">
    <p className="todoist-scope">
      {admin
        ? <>전체 할 일을 보고 있습니다. <span className="todoist-label">@{snapshot.publicLabel}</span> 라벨이 붙은 항목만 방문자에게 보입니다.</>
        : <>공개로 지정된 할 일만 표시합니다. 완료 체크는 관리자만 할 수 있습니다.</>}
    </p>
    {error && <p className="resource-error" role="status">{error}</p>}
    {actionError && <p className="resource-error" role="alert">{actionError}</p>}
    {!groups.length && <p className="update">{admin ? '오늘 할 일이 없습니다.' : '공개된 할 일이 없습니다.'}</p>}
    {groups.map((group) => <section key={group.id} className="todoist-group" aria-labelledby={`todoist-${group.id}`}>
      <h2 id={`todoist-${group.id}`}>{group.title}<span className="todoist-count">{group.tasks.length}</span></h2>
      <ul className="todoist-list">{group.tasks.map((task) => renderTask(task))}</ul>
    </section>)}
    {admin && completed.length > 0 && <section className="todoist-group" aria-labelledby="todoist-completed">
      <h2 id="todoist-completed">방금 완료<span className="todoist-count">{completed.length}</span></h2>
      <ul className="todoist-list">{completed.map((task) => renderTask(task, true))}</ul>
    </section>}
    <a className="dashboard-link todoist-open" href={todoistAppUrl} target="_blank" rel="noreferrer">
      Todoist에서 열기<ArrowUpRight size={14} aria-hidden="true" />
    </a>
  </div>;
}
