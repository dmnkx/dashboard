import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { SkeletonLines } from './Skeleton';
import { ArrowUpRight, CalendarClock, Circle, CircleCheck, Eye, Flag, Repeat, Undo2 } from 'lucide-react';

export type TodoistTask = {
  id: string;
  content: string;
  description: string;
  priority: number;
  due: { date: string | null; string: string | null; isRecurring: boolean } | null;
  deadline: string | null;
  project: string | null;
  projectId: string | null;
  sectionId: string | null;
  labels: string[];
  public: boolean;
  order: number;
  completedAt?: string | null;
};

export type TodoistSnapshot = {
  admin: boolean;
  configured: boolean;
  allPublic: boolean;
  tasks: TodoistTask[];
  sections?: TodoistSection[];
  completed?: TodoistTask[];
};

export type TodoistSection = { id: string; name: string; projectId: string; project: string | null };

type Column = { key: string; title: string; sectionId: string | null; tasks: TodoistTask[]; done?: TodoistTask[] };

const doneColumnName = '완료';
const doneDays = 14;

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

const dueKey = (task: TodoistTask) => task.due?.date ? localDateKey(parseDue(task.due.date)) : null;

// Todoist 설명은 마크다운이라 카드에는 링크·강조·제목 기호를 걷어 낸 글자만 보여 줍니다.
function plainText(markdown: string) {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s*[-*]\s+(\[[ x]\]\s+)?/gm, '· ')
    .trim();
}

function sortTasks(tasks: TodoistTask[]) {
  return [...tasks].sort((a, b) =>
    (dueKey(a) ?? '').localeCompare(dueKey(b) ?? '')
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
  // 서버 응답이 오기 전에 옮긴 위치를 먼저 보여 줍니다(낙관적 갱신).
  const [moved, setMoved] = useState<Record<string, string | null>>({});
  const [dropTarget, setDropTarget] = useState<string | null>(null);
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
        ? [{ ...task, completedAt: new Date().toISOString() }, ...list.filter((item) => item.id !== task.id)]
        : list.filter((item) => item.id !== task.id));
      onChanged();
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : '요청을 처리하지 못했습니다.');
    } finally {
      setPending(null);
    }
  }, [onChanged]);

  const move = useCallback(async (task: TodoistTask, sectionId: string | null, projectId: string | null) => {
    if (!projectId || (moved[task.id] ?? task.sectionId) === sectionId) return;
    setPending(task.id);
    setActionError('');
    setMoved((map) => ({ ...map, [task.id]: sectionId }));
    try {
      const response = await fetch(`/api/todoist/tasks/${encodeURIComponent(task.id)}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionId, projectId }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(typeof result?.detail === 'string' ? result.detail : '할 일을 옮기지 못했습니다.');
      }
      onChanged();
    } catch (reason) {
      setMoved((map) => {
        const next = { ...map };
        delete next[task.id];
        return next;
      });
      setActionError(reason instanceof Error ? reason.message : '할 일을 옮기지 못했습니다.');
    } finally {
      setPending(null);
    }
  }, [moved, onChanged]);

  // 새 목록을 받으면 낙관적 위치를 지웁니다.
  useEffect(() => { setMoved({}); }, [snapshot]);

  if (!snapshot) {
    return error ? <p className="update" role="status">{error}</p> : <SkeletonLines rows={7} label="할 일을 불러오는 중" />;
  }

  if (!snapshot.configured) {
    return <section className="todoist-setup" aria-labelledby="todoist-setup-title">
      <h2 id="todoist-setup-title">Todoist가 연결되지 않았습니다</h2>
      <p>비밀 저장소 <code>MINIPC</code> 보관함의 <code>Todoist Token</code> 항목에 API 토큰을 넣고 서버에서 <code>./deploy.sh restart</code>를 실행하세요.
        토큰은 Todoist의 설정 → 연동 → 개발자 메뉴에서 확인할 수 있습니다.</p>
    </section>;
  }

  const today = localDateKey();
  const completedIds = new Set(completed.map((task) => task.id));
  const sections = snapshot.sections ?? [];
  const sectionIds = new Set(sections.map((section) => section.id));
  const placed = snapshot.tasks
    .filter((task) => !completedIds.has(task.id))
    .map((task) => ({ ...task, sectionId: task.id in moved ? moved[task.id] : task.sectionId }));
  // 완료한 할 일: 방금 체크한 것 + 서버가 알려 주는 최근 완료 목록. 새로고침해도 남도록 서버 목록을 함께 씁니다.
  const doneTasks = [...completed, ...(snapshot.completed ?? []).filter((task) => !completedIds.has(task.id))]
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const doneSection = sections.find((section) => section.name.trim() === doneColumnName);
  const projectCount = new Set(sections.map((section) => section.projectId)).size;
  const unsectioned = sortTasks(placed.filter((task) => !task.sectionId || !sectionIds.has(task.sectionId)));
  const columns: Column[] = [
    ...(unsectioned.length || !sections.length
      ? [{ key: 'none', title: '섹션 없음', sectionId: null, tasks: unsectioned }] : []),
    ...sections.map((section) => ({
      key: section.id,
      title: projectCount > 1 && section.project ? `${section.project} / ${section.name}` : section.name,
      sectionId: section.id,
      tasks: sortTasks(placed.filter((task) => task.sectionId === section.id)),
      done: section.id === doneSection?.id ? doneTasks : undefined,
    })),
  ];
  const targetProject = (task: TodoistTask, column: Column) => column.sectionId
    ? sections.find((section) => section.id === column.sectionId)?.projectId ?? null
    : task.projectId;

  function onDrop(event: DragEvent<HTMLElement>, column: Column) {
    event.preventDefault();
    setDropTarget(null);
    const task = placed.find((item) => item.id === event.dataTransfer.getData('text/plain'));
    if (task) void move(task, column.sectionId, targetProject(task, column));
  }

  const renderTask = (task: TodoistTask, done = false) => {
    const due = dueLabel(task, today);
    const priority = priorityNames[task.priority];
    const current = columns.find((column) => column.sectionId === task.sectionId) ?? columns[0];
    return <li key={task.id} className={done ? 'todoist-task todoist-task-done' : 'todoist-task'}
      draggable={admin && !done && pending === null}
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', task.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      aria-busy={pending === task.id}>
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
        {task.description && !done && <span className="todoist-description">{plainText(task.description)}</span>}
        <span className="todoist-meta">
          {done && task.completedAt && <span className="todoist-due">
            <CircleCheck size={13} aria-hidden="true" />완료 {dateFormat.format(new Date(task.completedAt))} {timeFormat.format(new Date(task.completedAt))}
          </span>}
          {due && !done && <span className={isOverdue(task, today) ? 'todoist-due todoist-overdue' : 'todoist-due'}>
            <CalendarClock size={13} aria-hidden="true" />{due}
          </span>}
          {task.due?.isRecurring && <span title={task.due.string ?? undefined}><Repeat size={13} aria-label="반복" /></span>}
          {task.deadline && <span>마감 {dateFormat.format(parseDue(task.deadline))}</span>}
          {priority && <span className={`priority-${task.priority}`}><Flag size={13} aria-hidden="true" />{priority}</span>}
          {task.labels.map((label) => <span key={label} className="todoist-label">@{label}</span>)}
          {admin && task.public && !snapshot.allPublic && <span className="todoist-public"><Eye size={13} aria-hidden="true" />공개</span>}
        </span>
        {admin && !done && columns.length > 1 && <select className="todoist-move" aria-label={`${task.content} 열 이동`}
          value={current?.key} disabled={pending !== null}
          onChange={(event) => {
            const column = columns.find((item) => item.key === event.target.value);
            if (column) void move(task, column.sectionId, targetProject(task, column));
          }}>
          {columns.map((column) => <option key={column.key} value={column.key}>{column.title}</option>)}
        </select>}
      </div>
      {done && admin && (task.due?.isRecurring
        ? <span className="todoist-note">다음 반복으로 넘어감</span>
        : <button type="button" className="todoist-undo" disabled={pending !== null}
          onClick={() => change(task, 'reopen')} aria-label={`${task.content} 완료 취소`}>
          <Undo2 size={14} aria-hidden="true" />되돌리기
        </button>)}
    </li>;
  };

  return <div className="todoist-panel">
    <p className="todoist-scope">
      {snapshot.allPublic
        ? <>방문자도 같은 보드를 볼 수 있습니다. 카드 이동과 완료 체크는 관리자만 할 수 있습니다.</>
        : admin
          ? <>관리자용 전체 목록입니다. <Eye size={13} aria-label="공개" /> 표시가 있는 항목만 방문자에게 보입니다.</>
          : <>공개로 지정된 할 일만 표시합니다. 완료 체크는 관리자만 할 수 있습니다.</>}
    </p>
    {error && <p className="resource-error" role="status">{error}</p>}
    {actionError && <p className="resource-error" role="alert">{actionError}</p>}
    <div className="todoist-board" aria-label="할 일 칸반 보드">
      {columns.map((column) => <section key={column.key} aria-labelledby={`todoist-column-${column.key}`}
        className={dropTarget === column.key ? 'todoist-column todoist-column-drop' : 'todoist-column'}
        onDragOver={admin ? (event) => { event.preventDefault(); setDropTarget(column.key); } : undefined}
        onDragLeave={admin ? (event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
        } : undefined}
        onDrop={admin ? (event) => onDrop(event, column) : undefined}>
        <h2 id={`todoist-column-${column.key}`}>{column.title}<span className="todoist-count">{column.tasks.length + (column.done?.length ?? 0)}</span></h2>
        <ul className="todoist-list">
          {column.tasks.map((task) => renderTask(task))}
          {column.done?.map((task) => renderTask(task, true))}
        </ul>
        {!column.tasks.length && !column.done?.length && <p className="todoist-empty">{admin ? '여기로 끌어 놓기' : '비어 있음'}</p>}
      </section>)}
      {!doneSection && <section className="todoist-column todoist-column-done" aria-labelledby="todoist-completed">
        <h2 id="todoist-completed">{doneColumnName}<span className="todoist-count">{doneTasks.length}</span></h2>
        <ul className="todoist-list">{doneTasks.map((task) => renderTask(task, true))}</ul>
        {!doneTasks.length && <p className="todoist-empty">최근 {doneDays}일 안에 완료한 할 일이 없습니다</p>}
      </section>}
    </div>
    <a className="dashboard-link todoist-open" href={todoistAppUrl} target="_blank" rel="noreferrer">
      Todoist에서 열기<ArrowUpRight size={14} aria-hidden="true" />
    </a>
  </div>;
}
