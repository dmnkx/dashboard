import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Eraser, ImageUp, Pencil, Save, Trash2, Undo2 } from 'lucide-react';

import { Button } from './components/ui/button';

const presets = ['#111111', '#e5484d', '#f76b15', '#f5c400', '#30a46c', '#0091ff', '#8e4ec6', '#ffffff'];
const historyLimit = 30;

// 왼쪽 클릭(또는 터치·펜)은 그리기, 오른쪽 클릭은 지우기입니다. 캔버스는 투명 바탕에 그리고,
// 화면에서는 흰 배경 위에 보이며 저장할 때 흰 배경을 깔아 PNG로 내보냅니다.
export function WhiteboardPanel() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ erase: boolean; x: number; y: number } | null>(null);
  const lasso = useRef<{ x: number; y: number }[] | null>(null);
  const [sel, setSel] = useState<{ x: number; y: number }[] | null>(null);
  const undoStack = useRef<ImageData[]>([]);
  const [color, setColor] = useState(presets[0]);
  const [size, setSize] = useState(4);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [undoCount, setUndoCount] = useState(0);
  const [notice, setNotice] = useState('');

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
    setUndoCount(undoStack.current.length);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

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
    ctx.lineWidth = erase ? size * 4 : size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };

  const onDown = (event: PointerEvent<HTMLCanvasElement>) => {
    // 마우스는 왼쪽(0)=그리기, 오른쪽(2)=지우기. 가운데 버튼은 무시합니다. 터치·펜은 선택한 도구를 씁니다.
    if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 2) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    // 마우스 오른쪽 버튼: 누른 채 영역을 지정하고, 떼면 그 영역을 지웁니다.
    if (event.pointerType === 'mouse' && event.button === 2) {
      lasso.current = [point(event)];
      setSel(lasso.current);
      return;
    }
    const erase = tool === 'eraser';
    snapshot();
    const p = point(event);
    stroke.current = { erase, ...p };
    draw(p, { x: p.x + 0.01, y: p.y }, erase);
  };

  const onMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (lasso.current) {
      const p = point(event);
      const last = lasso.current[lasso.current.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) >= 2) {
        lasso.current = [...lasso.current, p];
        setSel(lasso.current);
      }
      return;
    }
    const current = stroke.current;
    if (!current) return;
    const p = point(event);
    draw(current, p, current.erase);
    stroke.current = { erase: current.erase, ...p };
  };

  const onUp = (event: PointerEvent<HTMLCanvasElement>) => {
    stroke.current = null;
    const path = lasso.current;
    if (!path) return;
    lasso.current = null;
    setSel(null);
    if (event.type === 'pointercancel' || path.length < 3) return;
    const canvas = canvasRef.current;
    const ctx = context();
    if (!canvas || !ctx) return;
    // 지나온 경로를 시작점과 이어 닫은 영역의 안쪽만 지웁니다.
    snapshot();
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    path.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.clip();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  };

  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    snapshot();
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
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
          <Button type="button" variant={tool === 'pen' ? 'default' : 'outline'} size="sm" onClick={() => setTool('pen')}><Pencil size={14} /> 펜</Button>
          <Button type="button" variant={tool === 'eraser' ? 'default' : 'outline'} size="sm" onClick={() => setTool('eraser')}><Eraser size={14} /> 지우개</Button>
        </div>
        <div className="wb-group" role="group" aria-label="색상">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={color === preset ? 'wb-swatch active' : 'wb-swatch'}
              style={{ background: preset }}
              aria-label={`색상 ${preset}`}
              onClick={() => { setColor(preset); setTool('pen'); }}
            />
          ))}
          <input type="color" value={color} aria-label="색상 직접 선택" onChange={(event) => { setColor(event.target.value); setTool('pen'); }} />
        </div>
        <label className="wb-size">굵기 {size}
          <input type="range" min={1} max={40} value={size} onChange={(event) => setSize(Number(event.target.value))} />
        </label>
        <div className="wb-group">
          <Button type="button" variant="outline" size="sm" onClick={undo} disabled={undoCount === 0}><Undo2 size={14} /> 되돌리기</Button>
          <Button type="button" variant="outline" size="sm" onClick={clear}><Trash2 size={14} /> 모두 지우기</Button>
          <label className="wb-file">
            <ImageUp size={14} /> 이미지 불러오기
            <input type="file" accept="image/*" onChange={load} />
          </label>
          <Button type="button" size="sm" onClick={save}><Save size={14} /> PNG 저장</Button>
        </div>
      </div>
      <p className="wb-hint">왼쪽 클릭: 그리기 · 오른쪽 클릭을 누른 채 자유롭게 영역을 둘러싸고 떼면 안쪽 삭제 · Ctrl+Z: 되돌리기 (터치는 위의 펜/지우개 선택)</p>
      {notice && <p className="wb-notice" role="alert">{notice}</p>}
      <div className="wb-stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="wb-canvas"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onContextMenu={(event) => event.preventDefault()}
        />
        {sel && (
          <svg className="wb-selection" aria-hidden="true">
            <polygon points={sel.map((q) => `${q.x},${q.y}`).join(' ')} />
          </svg>
        )}
      </div>
    </section>
  );
}
