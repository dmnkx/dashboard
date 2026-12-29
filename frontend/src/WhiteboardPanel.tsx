import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Eraser, ExternalLink, ImageUp, Lasso, Pencil, Save, Trash2, Undo2 } from 'lucide-react';

import { Button } from './components/ui/button';

const presets = ['#111111', '#e5484d', '#f76b15', '#f5c400', '#30a46c', '#0091ff', '#8e4ec6', '#ffffff'];
const historyLimit = 30;
const settingsKey = 'dmnkx.whiteboard.settings';

// 그림은 이 브라우저의 IndexedDB에만 저장합니다(서버로 보내지 않습니다). 새로고침해도 이어서 그릴 수 있게 하는 용도입니다.
function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('dmnkx-whiteboard', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drawing');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readDrawing(): Promise<Blob | null> {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const request = db.transaction('drawing').objectStore('drawing').get('current');
    request.onsuccess = () => resolve((request.result as Blob | undefined) ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function writeDrawing(blob: Blob): Promise<void> {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drawing', 'readwrite');
    tx.objectStore('drawing').put(blob, 'current');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function readSettings(): { color?: string; size?: number; eraserSize?: number } {
  try {
    return JSON.parse(localStorage.getItem(settingsKey) ?? '{}');
  } catch {
    return {};
  }
}

// 마우스 왼쪽 버튼(또는 터치·펜)만 쓰고, 숫자키 1=영역 이동, 2=펜, 3=브러시 지우개로 도구를 바꿉니다. 캔버스는 투명 바탕에 그리고,
// 화면에서는 흰 배경 위에 보이며 저장할 때 흰 배경을 깔아 PNG로 내보냅니다.
export function WhiteboardPanel({ standalone = false }: { standalone?: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ erase: boolean; x: number; y: number } | null>(null);
  type Pt = { x: number; y: number };
  const regionRef = useRef<{ pts: Pt[]; done: boolean } | null>(null);
  const [region, setRegionState] = useState<{ pts: Pt[]; done: boolean } | null>(null);
  const drag = useRef<{ start: Pt; float: HTMLCanvasElement; bx: number; by: number; base: ImageData; pts0: Pt[] } | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const saved = useRef(readSettings());
  const saveTimer = useRef<number | undefined>(undefined);
  const [eraserSize, setEraserSize] = useState(() => Math.min(200, Math.max(4, saved.current.eraserSize ?? 24)));
  const undoStack = useRef<ImageData[]>([]);
  const [color, setColor] = useState(() => (/^#[0-9a-f]{6}$/i.test(saved.current.color ?? '') ? saved.current.color! : presets[0]));
  const [size, setSize] = useState(() => Math.min(40, Math.max(1, saved.current.size ?? 4)));
  const [tool, setTool] = useState<'move' | 'pen' | 'eraser'>('pen');
  // 영역 이동의 선택 방식: 기본은 사각형이고, 1번을 다시 누를 때마다 자유 영역과 번갈아 바뀝니다.
  const [shape, setShape] = useState<'rect' | 'free'>('rect');
  const toolRef = useRef(tool);
  const shapeRef = useRef(shape);
  const rectStart = useRef<{ x: number; y: number } | null>(null);
  toolRef.current = tool;
  shapeRef.current = shape;
  const [undoCount, setUndoCount] = useState(0);
  const [notice, setNotice] = useState('');
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const context = () => canvasRef.current?.getContext('2d', { willReadFrequently: true }) ?? null;

  // 영역 크기에 캔버스를 정확히 맞추고, 이미 그린 내용은 왼쪽 위 기준으로 옮겨 둡니다(줄이면 잘립니다).
  const fit = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const width = Math.floor(wrap.clientWidth);
    const height = Math.floor(wrap.clientHeight);
    if (width < 1 || height < 1 || (canvas.width === width && canvas.height === height)) return;
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    if (canvas.width && canvas.height) copy.getContext('2d')?.drawImage(canvas, 0, 0);
    canvas.width = width;
    canvas.height = height;
    if (copy.width && copy.height) canvas.getContext('2d')?.drawImage(copy, 0, 0);
    undoStack.current = [];
    setUndoCount(0);
  }, []);

  useEffect(() => {
    fit();
    const wrap = wrapRef.current;
    const observer = wrap ? new ResizeObserver(fit) : null;
    if (wrap && observer) observer.observe(wrap);
    return () => observer?.disconnect();
  }, [fit]);

  // 그림이 바뀐 뒤 잠깐 기다렸다가 PNG로 저장합니다.
  const scheduleSave = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      canvasRef.current?.toBlob((blob) => {
        if (blob) writeDrawing(blob).catch(() => setNotice('브라우저에 그림을 저장하지 못했습니다. PNG로 저장해 두세요.'));
      }, 'image/png');
    }, 400);
  }, []);

  useEffect(() => {
    localStorage.setItem(settingsKey, JSON.stringify({ color, size, eraserSize }));
  }, [color, size, eraserSize]);

  // 열 때 저장된 그림을 복원합니다. 복원 전에 이미 그렸다면 덮어쓰지 않습니다.
  useEffect(() => {
    let cancelled = false;
    readDrawing().then(async (blob) => {
      const canvas = canvasRef.current;
      if (!blob || !canvas || cancelled || undoStack.current.length) return;
      const bitmap = await createImageBitmap(blob);
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      bitmap.close();
    }).catch(() => undefined);
    return () => { cancelled = true; window.clearTimeout(saveTimer.current); };
  }, []);

  const snapshot = () => {
    const canvas = canvasRef.current;
    const ctx = context();
    if (!canvas || !ctx) return;
    undoStack.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undoStack.current.length > historyLimit) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
  };

  const undo = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    const previous = undoStack.current.pop();
    if (ctx && previous) ctx.putImageData(previous, 0, 0);
    setRegion(null);
    setUndoCount(undoStack.current.length);
    scheduleSave();
  }, [scheduleSave]);

  const showToast = useCallback((text: string, error = false) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, error });
    toastTimer.current = window.setTimeout(() => setToast(null), 2000);
  }, []);

  // 선택한 영역(사각형·자유 영역)을 영역 크기로 잘라 흰 배경 PNG로 클립보드에 넣습니다.
  const copyRegion = useCallback(() => {
    const canvas = canvasRef.current;
    const current = regionRef.current;
    if (!canvas || !current?.done) return;
    if (!window.isSecureContext || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
      showToast('이 연결에서는 복사할 수 없습니다. HTTPS 주소로 열어 주세요.', true);
      return;
    }
    const pts = current.pts;
    const x0 = Math.max(0, Math.floor(Math.min(...pts.map((q) => q.x))));
    const y0 = Math.max(0, Math.floor(Math.min(...pts.map((q) => q.y))));
    const x1 = Math.min(canvas.width, Math.ceil(Math.max(...pts.map((q) => q.x))));
    const y1 = Math.min(canvas.height, Math.ceil(Math.max(...pts.map((q) => q.y))));
    if (x1 - x0 < 1 || y1 - y0 < 1) return;
    const out = document.createElement('canvas');
    out.width = x1 - x0;
    out.height = y1 - y0;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.translate(-x0, -y0);
    tracePath(ctx, pts);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x0, y0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    // Safari는 사용자 동작 안에서 약속(Promise)으로 넘겨야 쓰기를 허용합니다.
    const blob = new Promise<Blob>((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      .then(() => showToast('선택한 영역을 클립보드에 복사했습니다.'))
      .catch(() => showToast('클립보드에 복사하지 못했습니다. 브라우저 권한을 확인해 주세요.', true));
  }, [showToast]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'c' && toolRef.current === 'move' && regionRef.current?.done) {
        event.preventDefault();
        copyRegion();
        return;
      }
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') || (plain && event.key === '4')) {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, copyRegion]);

  // 1번: 다른 도구에서는 사각형 영역으로 들어가고, 이미 영역 이동이면 사각형↔자유 영역을 전환합니다.
  const pickMove = useCallback(() => {
    if (toolRef.current === 'move') {
      setShape((value) => (value === 'rect' ? 'free' : 'rect'));
    } else {
      setTool('move');
      setShape('rect');
      setCursor(null);
    }
  }, []);

  const chooseTool = useCallback((next: 'move' | 'pen' | 'eraser') => {
    setTool(next);
    setCursor(null);
    if (next !== 'move') setRegion(null);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '1') {
        pickMove();
        return;
      }
      const next = ({ '2': 'pen', '3': 'eraser' } as const)[event.key as '2' | '3'];
      if (next) chooseTool(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chooseTool, pickMove]);

  // 마우스 휠: 지우개(3)에서는 브러시 크기(위로 굴리면 커짐), 펜(2)에서는 색상 견본 순서대로 색상을 바꿉니다.
  // 트랙패드처럼 이벤트가 연달아 오는 입력에서 색이 휙휙 넘어가지 않도록 0.12초에 한 칸만 바꿉니다.
  const lastColorStep = useRef(0);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || tool === 'move') return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (tool === 'pen') {
        const now = performance.now();
        if (event.deltaY === 0 || now - lastColorStep.current < 120) return;
        lastColorStep.current = now;
        const step = event.deltaY > 0 ? 1 : -1;
        setColor((value) => {
          const index = presets.indexOf(value.toLowerCase());
          return presets[(index < 0 ? (step > 0 ? 0 : presets.length - 1) : (index + step + presets.length) % presets.length)];
        });
        return;
      }
      setEraserSize((value) => Math.min(200, Math.max(4, value + (event.deltaY < 0 ? 4 : -4))));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [tool]);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (event.currentTarget.width / rect.width),
      y: (event.clientY - rect.top) * (event.currentTarget.height / rect.height),
    };
  };

  const draw = (from: { x: number; y: number }, to: { x: number; y: number }, erase: boolean) => {
    const ctx = context();
    if (!ctx) return;
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = erase ? eraserSize : size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };

  const setRegion = (next: { pts: Pt[]; done: boolean } | null) => {
    regionRef.current = next;
    setRegionState(next);
  };

  const tracePath = (ctx: CanvasRenderingContext2D, pts: Pt[]) => {
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
  };

  const inside = (pts: Pt[], p: Pt) => {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i];
      const b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  };

  // 선택 영역 안의 그림을 떼어 내(원래 자리는 비움) 이동 중에는 그 조각만 다시 그립니다.
  const beginMove = (p: Pt, pts: Pt[]) => {
    const canvas = canvasRef.current;
    const ctx = context();
    if (!canvas || !ctx) return;
    snapshot();
    const bx = Math.max(0, Math.floor(Math.min(...pts.map((q) => q.x))));
    const by = Math.max(0, Math.floor(Math.min(...pts.map((q) => q.y))));
    const bw = Math.max(1, Math.min(canvas.width, Math.ceil(Math.max(...pts.map((q) => q.x)))) - bx);
    const bh = Math.max(1, Math.min(canvas.height, Math.ceil(Math.max(...pts.map((q) => q.y)))) - by);
    const float = document.createElement('canvas');
    float.width = bw;
    float.height = bh;
    const fctx = float.getContext('2d');
    if (!fctx) return;
    fctx.translate(-bx, -by);
    tracePath(fctx, pts);
    fctx.clip();
    fctx.drawImage(canvas, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    tracePath(ctx, pts);
    ctx.clip();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    drag.current = { start: p, float, bx, by, base: ctx.getImageData(0, 0, canvas.width, canvas.height), pts0: pts };
  };

  const onDown = (event: PointerEvent<HTMLCanvasElement>) => {
    // 마우스는 왼쪽 버튼만 씁니다. 터치·펜은 주 입력을 그대로 씁니다.
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = point(event);
    if (tool === 'move') {
      const current = regionRef.current;
      if (current?.done) {
        // 영역 안쪽이면 이동을 시작하고, 바깥쪽이면 선택을 취소합니다.
        if (inside(current.pts, p)) beginMove(p, current.pts);
        else setRegion(null);
      } else {
        rectStart.current = p;
        setRegion({ pts: [p], done: false });
      }
      return;
    }
    const erase = tool === 'eraser';
    snapshot();
    stroke.current = { erase, ...p };
    draw(p, { x: p.x + 0.01, y: p.y }, erase);
  };

  const onMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const p = point(event);
    setCursor(tool === 'eraser' ? p : null);
    const moving = drag.current;
    if (moving) {
      const dx = p.x - moving.start.x;
      const dy = p.y - moving.start.y;
      const ctx = context();
      if (ctx) {
        ctx.putImageData(moving.base, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(moving.float, moving.bx + dx, moving.by + dy);
      }
      setRegion({ pts: moving.pts0.map((q) => ({ x: q.x + dx, y: q.y + dy })), done: true });
      return;
    }
    const drafting = regionRef.current;
    if (drafting && !drafting.done) {
      const start = rectStart.current;
      if (shapeRef.current === 'rect' && start) {
        setRegion({ pts: [start, { x: p.x, y: start.y }, p, { x: start.x, y: p.y }], done: false });
        return;
      }
      const last = drafting.pts[drafting.pts.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) >= 2) setRegion({ pts: [...drafting.pts, p], done: false });
      return;
    }
    const current = stroke.current;
    if (!current) return;
    draw(current, p, current.erase);
    stroke.current = { erase: current.erase, ...p };
  };

  const onUp = (event: PointerEvent<HTMLCanvasElement>) => {
    stroke.current = null;
    scheduleSave();
    if (drag.current) {
      drag.current = null;
      return;
    }
    const drafting = regionRef.current;
    if (drafting && !drafting.done) {
      const xs = drafting.pts.map((q) => q.x);
      const ys = drafting.pts.map((q) => q.y);
      const tooSmall = shapeRef.current === 'rect' && (Math.max(...xs) - Math.min(...xs) < 3 || Math.max(...ys) - Math.min(...ys) < 3);
      rectStart.current = null;
      setRegion(event.type === 'pointercancel' || drafting.pts.length < 3 || tooSmall ? null : { pts: drafting.pts, done: true });
    }
  };

  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    snapshot();
    setRegion(null);
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    scheduleSave();
  };

  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
      link.href = url;
      link.download = `whiteboard_${stamp}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  };

  const load = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setNotice('이미지 파일만 불러올 수 있습니다.');
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const canvas = canvasRef.current;
      const ctx = context();
      if (canvas && ctx) {
        snapshot();
        // 캔버스보다 크면 비율을 유지해 줄이고, 작으면 원래 크기로 가운데에 놓습니다.
        const scale = Math.min(1, canvas.width / image.width, canvas.height / image.height);
        const w = image.width * scale;
        const h = image.height * scale;
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        setNotice('');
        scheduleSave();
      }
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setNotice('이미지를 읽지 못했습니다. 다른 파일을 선택해 주세요.');
    };
    image.src = url;
  };

  return (
    <section className="wb-panel">
      <div className="wb-toolbar">
        <div className="wb-group" role="group" aria-label="도구">
          <Button type="button" variant={tool === 'move' ? 'default' : 'outline'} size="sm" className="wb-tool-move" onClick={pickMove}><Lasso size={14} /> 1 영역 이동{tool === 'move' ? (shape === 'rect' ? ' · 사각형' : ' · 자유') : ''}</Button>
          <Button type="button" variant={tool === 'pen' ? 'default' : 'outline'} size="sm" onClick={() => chooseTool('pen')}><Pencil size={14} /> 2 펜</Button>
          <Button type="button" variant={tool === 'eraser' ? 'default' : 'outline'} size="sm" className="wb-tool-eraser" onClick={() => chooseTool('eraser')}><Eraser size={14} /> 3 지우개 {tool === 'eraser' ? eraserSize : ''}</Button>
          <Button type="button" variant="outline" size="sm" onClick={undo} disabled={undoCount === 0}><Undo2 size={14} /> 4 되돌리기</Button>
        </div>
        <div className="wb-group" role="group" aria-label="색상">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={color === preset ? 'wb-swatch active' : 'wb-swatch'}
              style={{ background: preset }}
              aria-label={`색상 ${preset}`}
              onClick={() => { setColor(preset); chooseTool('pen'); }}
            />
          ))}
          <input type="color" value={color} aria-label="색상 직접 선택" onChange={(event) => { setColor(event.target.value); chooseTool('pen'); }} />
        </div>
        <label className="wb-size">굵기 {size}
          <input type="range" min={1} max={40} value={size} onChange={(event) => setSize(Number(event.target.value))} />
        </label>
        <div className="wb-group">
          <Button type="button" variant="outline" size="sm" onClick={clear}><Trash2 size={14} /> 모두 지우기</Button>
          <label className="wb-file">
            <ImageUp size={14} /> 이미지 불러오기
            <input type="file" accept="image/*" onChange={load} />
          </label>
          <Button type="button" size="sm" onClick={save}><Save size={14} /> PNG 저장</Button>
          {!standalone && (
            <Button type="button" variant="outline" size="sm" onClick={() => window.open('/board', 'dmnkx-whiteboard', 'popup=yes,width=1280,height=860')}>
              <ExternalLink size={14} /> 새 창으로 열기
            </Button>
          )}
        </div>
      </div>
      {notice && <p className="wb-notice" role="alert">{notice}</p>}
      <div className="wb-stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className={tool === 'eraser' ? 'wb-canvas wb-canvas-brush' : 'wb-canvas'}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={() => setCursor(null)}
        />
        {toast && <div className={toast.error ? 'wb-toast wb-toast-error' : 'wb-toast'} role="status">{toast.text}</div>}
        {tool === 'eraser' && cursor && (
          <div className="wb-brush" style={{ left: cursor.x, top: cursor.y, width: eraserSize, height: eraserSize }} />
        )}
        {region && (
          <svg className="wb-selection wb-region" aria-hidden="true">
            <polygon points={region.pts.map((q) => `${q.x},${q.y}`).join(' ')} />
          </svg>
        )}
      </div>
    </section>
  );
}
