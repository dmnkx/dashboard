import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Search, type LucideIcon } from 'lucide-react';

export type PaletteCommand = {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  keywords?: string[];
  run: () => void;
};

const recentKey = 'dmnkx.palette.recent';
const recentLimit = 5;

function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecent(id: string) {
  try {
    const next = [id, ...readRecent().filter((recent) => recent !== id)].slice(0, recentLimit);
    localStorage.setItem(recentKey, JSON.stringify(next));
  } catch {
    // 저장소를 쓸 수 없으면 최근 항목 없이 동작합니다.
  }
}

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, '');

// 연속 일치는 앞쪽일수록, 띄엄띄엄 일치는 글자 사이가 가까울수록 높은 순위를 줍니다.
function scoreText(query: string, text: string): number | null {
  const target = normalize(text);
  const index = target.indexOf(query);
  if (index >= 0) return index;
  let position = -1;
  let gaps = 0;
  for (const character of query) {
    const next = target.indexOf(character, position + 1);
    if (next < 0) return null;
    if (position >= 0) gaps += next - position - 1;
    position = next;
  }
  return 100 + gaps;
}

function scoreCommand(query: string, command: PaletteCommand) {
  const scores = [command.label, ...(command.keywords ?? [])]
    .map((text) => scoreText(query, text))
    .filter((score): score is number => score !== null);
  return scores.length ? Math.min(...scores) : null;
}

export const paletteShortcut = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl+K';

export function isPaletteShortcut(event: globalThis.KeyboardEvent) {
  if (event.key === 'F1') return true;
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  const key = event.key.toLowerCase();
  return (key === 'k' && !event.shiftKey) || (key === 'p' && event.shiftKey);
}

export function CommandPalette({ open, commands, onClose }: {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setQuery('');
      setActive(0);
      setRecent(readRecent());
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  const results = useMemo(() => {
    const normalized = normalize(query);
    if (!normalized) {
      const recentCommands = recent
        .map((id) => commands.find((command) => command.id === id))
        .filter((command): command is PaletteCommand => Boolean(command));
      return [
        ...recentCommands.map((command) => ({ command, group: '최근 사용' })),
        ...commands.filter((command) => !recent.includes(command.id)).map((command) => ({ command, group: command.group })),
      ];
    }
    return commands
      .map((command, order) => ({ command, order, score: scoreCommand(normalized, command) }))
      .filter((result): result is typeof result & { score: number } => result.score !== null)
      .sort((a, b) => a.score - b.score || a.order - b.order)
      .map(({ command }) => ({ command, group: command.group }));
  }, [commands, query, recent]);

  const selected = Math.min(active, Math.max(results.length - 1, 0));

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, results]);

  function execute(command: PaletteCommand) {
    saveRecent(command.id);
    // 다음 동작이 다른 대화상자를 열 수 있으므로 팔레트를 먼저 닫아 포커스가 돌아오게 합니다.
    dialog.current?.close();
    command.run();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!results.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((selected + step + results.length) % results.length);
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      const result = results[selected];
      if (result) execute(result.command);
    }
  }

  const optionId = (index: number) => `palette-option-${index}`;

  return <dialog ref={dialog} className="palette" aria-label="명령 팔레트" onClose={onClose}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="palette-input">
      <Search size={16} aria-hidden="true" />
      <input type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list"
        aria-activedescendant={results.length ? optionId(selected) : undefined} aria-label="명령 또는 화면 검색"
        placeholder="이동할 화면이나 실행할 명령을 입력하세요" autoComplete="off" spellCheck={false}
        value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} />
    </div>
    <ul className="palette-list" id="palette-list" role="listbox" aria-label="검색 결과" ref={list}>
      {results.map(({ command, group }, index) => {
        const Icon = command.icon;
        const showGroup = index === 0 || results[index - 1].group !== group;
        return <li key={`${group}-${command.id}`} id={optionId(index)} role="option" aria-selected={index === selected}
          className={showGroup && index > 0 ? 'palette-option palette-group-start' : 'palette-option'}
          onMouseMove={() => { if (index !== selected) setActive(index); }}
          onClick={() => execute(command)}>
          <Icon size={16} aria-hidden="true" />
          <span className="palette-label">{command.label}</span>
          {showGroup && <span className="palette-group">{group}</span>}
        </li>;
      })}
    </ul>
    {!results.length && <p className="palette-empty" role="status">일치하는 항목이 없습니다.</p>}
  </dialog>;
}
