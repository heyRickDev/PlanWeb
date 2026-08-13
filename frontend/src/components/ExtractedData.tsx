import { useRef, useState, useCallback, useEffect, useMemo } from 'react';
import type { ExtractedBlock, ExtractedEntry } from '../types';
import type { CropJob } from '../App';
import './ExtractedData.css';

interface Selected {
  blockIdx: number;
  entryIdx: number;
}

interface Props {
  jobs: CropJob[];
  activeJobId: string;
  imageBase64: string;
  conferidos: Set<string>;
  onConferir: (key: string) => void;
  onUnconferir: (key: string) => void;
  onSelectJob: (id: string) => void;
  onMinimize: () => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.5;

function cloneBlocks(blocks: ExtractedBlock[]): ExtractedBlock[] {
  return blocks.map((b) => ({
    ...b,
    entries: b.entries.map((e) => ({ ...e })),
  }));
}

const FORMATO_BY_PARTIAL_COUNT: Record<number, string> = {
  1: '1',
  2: '5',
  3: '12',
  4: '39',
};

const PARTIAL_LABELS = ['A', 'B', 'C', 'D'];

const PARTIAL_COUNT_BY_FORMATO: Record<string, number> = {
  '1': 1,
  '5': 2,
  '12': 3,
  '39': 4,
};

function splitPartials(dimensions: string): string[] {
  return dimensions
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
}

function computeFormato(dimensions: string): string {
  return FORMATO_BY_PARTIAL_COUNT[dimensions.split('+').length] ?? '';
}

function getShape(formato: string, count: number): 'straight' | 'l' | 'u' | 'stirrup' | 'none' {
  if (formato === '1') return 'straight';
  if (formato === '5') return 'l';
  if (formato === '12') return 'u';
  if (formato === '39') return 'stirrup';
  if (count === 1) return 'straight';
  if (count === 2) return 'l';
  if (count === 3) return 'u';
  if (count === 4) return 'stirrup';
  return 'none';
}

function ShapePreview({ dimensions, formato }: { dimensions: string; formato: string }) {
  const parts = splitPartials(dimensions);
  const [a, b, c, d] = parts;
  const shape = getShape(formato, parts.length);

  if (shape === 'straight') {
    return (
      <svg viewBox="0 0 140 140" className="shape-svg">
        <line x1="20" y1="75" x2="130" y2="75" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
        <text x="70" y="65" textAnchor="middle">{a}</text>
      </svg>
    );
  }

  if (shape === 'l') {
    return (
      <svg viewBox="0 0 140 140" className="shape-svg">
        <path d="M 45 50 L 45 80 L 130 80 " fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <text x="36" y="65" textAnchor="middle" className="sideways">{a}</text>
        <text x="90" y="96" textAnchor="middle">{b}</text>
      </svg>
    );
  }

  if (shape === 'u') {
    return (
      <svg viewBox="0 0 140 140" className="shape-svg">
        <path d="M 35 55 L 35 85 L 120 85 L 120 55" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <text x="26" y="70" textAnchor="middle" className="sideways">{a}</text>
        <text x="80" y="100" textAnchor="middle">{b}</text>
        <text x="134" y="70" textAnchor="middle" className="sideways">{c}</text>
      </svg>
    );
  }

  if (shape === 'stirrup') {
    return (
      <svg viewBox="0 0 140 140" className="shape-svg">
        <rect x="45" y="30" width="60" height="85" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round"/>
        <text x="70" y="22" textAnchor="middle">{a}</text>
        <text x="122" y="74" textAnchor="middle" className="sideways">{b}</text>
        <text x="70" y="132" textAnchor="middle">{c}</text>
        <text x="36" y="74" textAnchor="middle" className="sideways">{d}</text>
      </svg>
    );
  }

  return <p className="no-data">No shape</p>;
}

export default function ExtractedData({ jobs, activeJobId, imageBase64, conferidos, onConferir, onUnconferir, onSelectJob, onMinimize }: Props) {
  const modalRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const srcImgRef = useRef<HTMLImageElement | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const offset = useRef({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [tab, setTab] = useState<'review' | 'conferidos'>('review');
  const [blocksMap, setBlocksMap] = useState<Record<string, ExtractedBlock[]>>({});
  const lastConferirRef = useRef(0);
  const pendingSelectFirstRef = useRef(false);
  const pendingSelectTargetRef = useRef<Selected | null>(null);
  const posicaoRef = useRef<HTMLInputElement>(null);

  const activeJob = jobs.find((j) => j.id === activeJobId) ?? null;
  const crop = activeJob?.crop ?? { x: 0, y: 0, width: 0, height: 0 };

  const blocks = blocksMap[activeJobId] ?? [];

  const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

  const drawCrop = useCallback((z: number) => {
    const canvas = canvasRef.current;
    const img = srcImgRef.current;
    if (!canvas || !img) return;
    const w = Math.round(crop.width * z);
    const h = Math.round(crop.height * z);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, w, h);
  }, [crop]);

  const drawMarks = useCallback((z: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const job = jobs.find((j) => j.id === activeJobId);
    const blocks = job?.result?.blocks ?? [];
    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = Math.max(3, z * 2);
    ctx.lineCap = 'round';
    const size = Math.max(7, z * 9);
    blocks.forEach((block, bi) => {
      block.entries.forEach((entry, ei) => {
        if (!conferidos.has(`${activeJobId}:${bi}:${ei}`)) return;
        const x = (entry.x / 1000) * crop.width * z;
        const y = (entry.y / 1000) * crop.height * z;
        ctx.beginPath();
        ctx.moveTo(x - size, y - 5);
        ctx.lineTo(x - size * 0.5, y + size * 0.3);
        ctx.lineTo(x + size, y - size * 1.5);
        ctx.stroke();
        ctx.font = `bold ${Math.max(20, z * 12)}px sans-serif`;
        ctx.fillStyle = '#e01818';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        ctx.fillText(entry.number, x - size - z * 4, y);
      });
    });
  }, [jobs, activeJobId, conferidos, crop]);

  useEffect(() => {
    if (!activeJob) return;
    setBlocksMap((prev) => {
      if (prev[activeJob.id]) return prev;
      return { ...prev, [activeJob.id]: activeJob.result ? cloneBlocks(activeJob.result.blocks) : [] };
    });
  }, [activeJob]);

  useEffect(() => {
    if (srcImgRef.current) {
      drawCrop(zoom);
      return;
    }
    const img = new Image();
    img.onload = () => {
      srcImgRef.current = img;
      drawCrop(zoom);
      drawMarks(zoom);
    };
    img.src = `data:image/png;base64,${imageBase64}`;
  }, [imageBase64, drawMarks]);

  useEffect(() => {
    if (!srcImgRef.current) return;
    drawCrop(zoom);
    drawMarks(zoom);
  }, [drawCrop, drawMarks, zoom, tab]);

  const handleWheel = useCallback((e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom((prev) => clampZoom(prev + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
  }, []);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    vp.addEventListener('wheel', handleWheel, { passive: false });
    return () => vp.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  useEffect(() => {
    const el = modalRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos({ x: Math.max(0, window.innerWidth - rect.width - 20), y: 80 });
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    offset.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    setDragging(true);
  }, [pos]);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    if (!dragging) return;
    setPos({ x: e.clientX - offset.current.x, y: e.clientY - offset.current.y });
  }, [dragging]);

  const handlePointerUp = useCallback(() => setDragging(false), []);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dragging, handlePointerMove, handlePointerUp]);

  const selectEntry = useCallback((blockIdx: number, entryIdx: number) => {
    setSelected({ blockIdx, entryIdx });
    const entry = blocks[blockIdx].entries[entryIdx];
    const vp = viewportRef.current;
    if (!vp) return;
    const px = (entry.x / 1000) * crop.width * zoom;
    const py = (entry.y / 1000) * crop.height * zoom;
    const targetX = px - vp.clientWidth / 2;
    const targetY = py - vp.clientHeight / 2;
    vp.scrollTo({ left: Math.max(0, targetX), top: Math.max(0, targetY), behavior: 'smooth' });
  }, [blocks, zoom, crop]);

  const updateEntry = useCallback((blockIdx: number, entryIdx: number, field: keyof ExtractedEntry, value: string) => {
    setBlocksMap((prev) => {
      const prevBlocks = prev[activeJobId];
      if (!prevBlocks) return prev;
      const next = cloneBlocks(prevBlocks);
      (next[blockIdx].entries[entryIdx] as unknown as Record<string, string | number>)[field] = value;
      return { ...prev, [activeJobId]: next };
    });
  }, [activeJobId]);

  const handlePartialChange = useCallback((idx: number, value: string) => {
    setBlocksMap((prev) => {
      const prevBlocks = prev[activeJobId];
      if (!prevBlocks || !selected) return prev;
      const next = cloneBlocks(prevBlocks);
      const entry = next[selected.blockIdx].entries[selected.entryIdx];
      const parts = entry.dimensions.split('+');
      const shape = getShape(entry.formato, parts.length);
      const comp = entry.length.trim() === '' ? NaN : Number(entry.length);
      const parseNum = (s: string | undefined): number => (s === undefined || s.trim() === '' ? NaN : Number(s));
      const fmtNum = (n: number): string => String(Math.round(n * 1000) / 1000);

      if (shape === 'stirrup') {
        if (idx === 0 || idx === 2) {
          parts[0] = value;
          parts[2] = value;
        } else {
          parts[1] = value;
          parts[3] = value;
        }
      } else if (shape === 'u') {
        if (idx === 0 || idx === 2) {
          parts[0] = value;
          parts[2] = value;
        } else {
          parts[1] = value;
        }
        const a = parseNum(parts[0]);
        const c = parseNum(parts[2]);
        if (Number.isFinite(a) && Number.isFinite(c) && Number.isFinite(comp)) {
          parts[1] = fmtNum(comp - (a + c));
        }
      } else if (shape === 'l') {
        if (idx === 0) {
          parts[0] = value;
          const a = parseNum(value);
          if (Number.isFinite(a) && Number.isFinite(comp)) parts[1] = fmtNum(comp - a);
        } else {
          parts[1] = value;
          const b = parseNum(value);
          if (Number.isFinite(b) && Number.isFinite(comp)) parts[0] = fmtNum(comp - b);
        }
      } else {
        parts[idx] = value;
      }

      const dimensions = parts.join('+');
      entry.dimensions = dimensions;
      entry.formato = computeFormato(dimensions);
      return { ...prev, [activeJobId]: next };
    });
  }, [activeJobId, selected]);

  const handleFormatoChange = useCallback((value: string) => {
    setBlocksMap((prev) => {
      const prevBlocks = prev[activeJobId];
      if (!prevBlocks || !selected) return prev;
      const next = cloneBlocks(prevBlocks);
      const entry = next[selected.blockIdx].entries[selected.entryIdx];
      entry.formato = value;
      const targetCount = PARTIAL_COUNT_BY_FORMATO[value];
      if (targetCount === undefined) return { ...prev, [activeJobId]: next };
      const parts = splitPartials(entry.dimensions);
      const nextParts: string[] = [];
      for (let i = 0; i < targetCount; i++) {
        nextParts.push(parts[i] ?? '');
      }
      nextParts[0] = entry.length;
      entry.dimensions = nextParts.join('+');
      return { ...prev, [activeJobId]: next };
    });
  }, [activeJobId, selected]);

  const switchJob = useCallback((id: string) => {
    setSelected(null);
    setZoom(0.5);
    onSelectJob(id);
  }, [onSelectJob]);

  const handleConferir = useCallback(() => {
    if (!selected) return;
    const now = Date.now();
    if (now - lastConferirRef.current < 250) return;
    lastConferirRef.current = now;

    const key = `${activeJobId}:${selected.blockIdx}:${selected.entryIdx}`;
    onConferir(key);

    const { blockIdx, entryIdx } = selected;
    let nextBlockIdx = blockIdx;
    let nextEntryIdx = entryIdx + 1;
    if (nextEntryIdx >= (blocks[blockIdx]?.entries.length ?? 0)) {
      nextBlockIdx = blockIdx + 1;
      nextEntryIdx = 0;
    }
    if (nextBlockIdx < blocks.length && blocks[nextBlockIdx]?.entries[nextEntryIdx]) {
      selectEntry(nextBlockIdx, nextEntryIdx);
    } else {
      const doneJobs = jobs.filter((j) => j.status === 'done' || j.status === 'error');
      const jobIdx = doneJobs.findIndex((j) => j.id === activeJobId);
      const nextJob = doneJobs[jobIdx + 1];
      if (nextJob) {
        pendingSelectFirstRef.current = true;
        switchJob(nextJob.id);
      }
    }
  }, [selected, activeJobId, blocks, selectEntry, jobs, switchJob, onConferir]);

  const handleEntryDetailKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter') return;
    const target = e.target as HTMLElement;
    if (target.tagName !== 'INPUT') return;
    e.preventDefault();
    const inputs = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input:not(:disabled)'));
    const idx = inputs.indexOf(target as HTMLInputElement);
    const next = inputs[idx + 1];
    if (next) {
      next.focus();
      next.select();
    } else {
      handleConferir();
    }
  }, [handleConferir]);

  const handleDeleteEntry = useCallback(() => {
    if (!selected) return;
    const { blockIdx, entryIdx } = selected;
    setBlocksMap((prev) => {
      const prevBlocks = prev[activeJobId];
      if (!prevBlocks) return prev;
      const next = cloneBlocks(prevBlocks);
      next[blockIdx].entries.splice(entryIdx, 1);
      if (next[blockIdx].entries.length === 0) {
        next.splice(blockIdx, 1);
      }
      return { ...prev, [activeJobId]: next };
    });
    setSelected(null);
  }, [selected, activeJobId]);

  const selectedEntry = selected && blocks[selected.blockIdx] ? blocks[selected.blockIdx].entries[selected.entryIdx] : null;

  const isCurrentConferido = selected
    ? conferidos.has(`${activeJobId}:${selected.blockIdx}:${selected.entryIdx}`)
    : false;

  useEffect(() => {
    if (!selected) return;
    const input = posicaoRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [selected]);

  useEffect(() => {
    if (blocksMap[activeJobId] === undefined) return;
    if (pendingSelectTargetRef.current) {
      const target = pendingSelectTargetRef.current;
      pendingSelectTargetRef.current = null;
      selectEntry(target.blockIdx, target.entryIdx);
    } else if (pendingSelectFirstRef.current) {
      pendingSelectFirstRef.current = false;
      const firstBlock = blocks[0];
      if (firstBlock?.entries.length) {
        selectEntry(0, 0);
      }
    }
  }, [activeJobId, blocks, blocksMap, selectEntry]);

  const canvasW = Math.round(crop.width * zoom);
  const canvasH = Math.round(crop.height * zoom);

  const doneJobs = useMemo(() => jobs.filter((j) => j.status === 'done' || j.status === 'error'), [jobs]);
  const currentIdx = doneJobs.findIndex((j) => j.id === activeJobId);

  const conferidoItems = useMemo(() => {
    const items: {
      key: string;
      jobId: string;
      blockIdx: number;
      entryIdx: number;
      blockName: string;
      number: string;
      quantity: string;
      diameter: string;
      length: string;
      formato: string;
      dimensions: string;
    }[] = [];
    for (const job of jobs) {
      if (job.status !== 'done' || !job.result) continue;
      const jobBlocks = blocksMap[job.id] ?? job.result.blocks;
      jobBlocks.forEach((block, bi) => {
        block.entries.forEach((entry, ei) => {
          const key = `${job.id}:${bi}:${ei}`;
          if (!conferidos.has(key)) return;
          items.push({
            key,
            jobId: job.id,
            blockIdx: bi,
            entryIdx: ei,
            blockName: block.name,
            number: entry.number,
            quantity: entry.quantity,
            diameter: entry.diameter,
            length: entry.length,
            formato: entry.formato,
            dimensions: entry.dimensions,
          });
        });
      });
    }
    return items;
  }, [jobs, conferidos, blocksMap]);

  const handleJumpToConferido = useCallback((jobId: string, blockIdx: number, entryIdx: number) => {
    setTab('review');
    if (jobId !== activeJobId) {
      pendingSelectTargetRef.current = { blockIdx, entryIdx };
      switchJob(jobId);
    } else {
      selectEntry(blockIdx, entryIdx);
    }
  }, [activeJobId, switchJob, selectEntry]);

  return (
    <div
      ref={modalRef}
      className="modal"
      style={{ left: pos.x, top: pos.y }}
    >
      <div
        className="modal-header"
        onPointerDown={handlePointerDown}
      >
        <span>Conferência</span>
        <div className="modal-header-actions">
          <button className="modal-minimize" onClick={onMinimize} title="Minimize">Ocultar</button>
        </div>
      </div>
      <div className="modal-tabs">
        <button
          className={tab === 'review' ? 'active' : ''}
          onClick={() => setTab('review')}
        >
          A conferir
        </button>
        <button
          className={tab === 'conferidos' ? 'active' : ''}
          onClick={() => setTab('conferidos')}
        >
          Conferidos{conferidos.size > 0 ? ` (${conferidos.size})` : ''}
        </button>
      </div>
      <div className="modal-body">
        {tab === 'conferidos' ? (
          <div className="conferidos-panel">
            {conferidoItems.length === 0 ? (
              <p className="no-data">No confirmed entries yet.</p>
            ) : (
              <table className="conferidos-list">
                <thead>
                  <tr>
                    <th>Elemento</th>
                    <th>Posição</th>
                    <th>Qtde</th>
                    <th>Bitola</th>
                    <th>Comp.</th>
                    <th>Formato</th>
                    <th>A</th>
                    <th>B</th>
                    <th>C</th>
                    <th>D</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {conferidoItems.map((item) => (
                    <tr key={item.key} onClick={() => handleJumpToConferido(item.jobId, item.blockIdx, item.entryIdx)}>
                      <td>{item.blockName}</td>
                      <td>{item.number}</td>
                      <td>{item.quantity}</td>
                      <td>{item.diameter}</td>
                      <td>{item.length}</td>
                      <td>{item.formato}</td>
                      {PARTIAL_LABELS.map((label, i) => (
                        <td className='partial-cell' key={label}>{item.dimensions.split('+')[i] ?? ''}</td>
                      ))}
                      <td>
                        <button
                          className="conferidos-remove"
                          title="Remove from conferidos"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUnconferir(item.key);
                          }}
                        >
                          &times;
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
        <div className="modal-content">
          <div className="crop-panel">
            <div className="crop-zoom-bar">
              <button onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))} disabled={zoom <= MIN_ZOOM}>&minus;</button>
              <span>{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))} disabled={zoom >= MAX_ZOOM}>+</button>
            </div>
            <div className="crop-viewport" ref={viewportRef}>
              <canvas
                ref={canvasRef}
                width={canvasW}
                height={canvasH}
              />
            </div>
          </div>
          <div className="data-panel">
            <div className="job-nav-entrylist-wrapper">
              <div className="job-nav">
                <button className="nav-arrow" disabled={currentIdx <= 0} onClick={() => switchJob(doneJobs[currentIdx - 1].id)}>
                  &larr;
                </button>
                <div className="job-dots">
                  {doneJobs.map((j, i) => (
                    <button
                      key={j.id}
                      className={`job-dot ${j.id === activeJobId ? 'active' : ''} status-${j.status}`}
                      onClick={() => switchJob(j.id)}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <button className="nav-arrow" disabled={currentIdx < 0 || currentIdx >= doneJobs.length - 1} onClick={() => switchJob(doneJobs[currentIdx + 1].id)}>
                  &rarr;
                </button>
                <button className="nav-delete" onClick={handleDeleteEntry} disabled={!selected} title="Delete selected entry">
                  &times;
                </button>
              </div>
            {blocks.length === 0 ? (
              <p className="no-data">Nenhuma posição encontrada.</p>
            ) : (
              <div className="entry-list">
                <table>
                  <thead>
                    <tr>
                      <th>Elemento</th>
                      <th>Posição</th>
                    </tr>
                  </thead>
                  <tbody>
                    {blocks.map((block, bi) =>
                      block.entries.map((entry, ei) => {
                        const isActive = selected?.blockIdx === bi && selected.entryIdx === ei;
                        return (
                          <tr
                            key={`${bi}-${ei}`}
                            className={`${isActive ? 'active' : ''}${isCurrentConferido ? 'test' : ''}`}
                            onClick={() => selectEntry(bi, ei)}
                          >
                            <td>{block.name}</td>
                            <td>{entry.number}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {activeJob?.status === 'error' && (
              <p className="job-error">{activeJob.error}</p>
            )}
            </div>
            {selected && selectedEntry && (
              <div className="entry-detail" ref={detailRef} onKeyDown={handleEntryDetailKeyDown}>
                <div className="detail-grid">
                  <div className="entries-wrapper">
                    <label>
                    Elemento
                    <input
                      value={blocks[selected.blockIdx].name}
                      onChange={(e) => updateEntry(selected.blockIdx, selected.entryIdx, 'quantity', e.target.value)}
                      disabled
                    />
                  </label>
                  <label>
                    Posição
                    <input
                      ref={posicaoRef}
                      value={selectedEntry.number}
                      onChange={(e) => updateEntry(selected.blockIdx, selected.entryIdx, 'number', e.target.value)}
                    />
                  </label>
                  <label>
                    Quantidade
                    <input
                      value={selectedEntry.quantity}
                      onChange={(e) => updateEntry(selected.blockIdx, selected.entryIdx, 'quantity', e.target.value)}
                    />
                  </label>
                  </div>
                  <div className="entries-wrapper">
                    <label>
                    Bitola
                    <input
                      value={selectedEntry.diameter}
                      onChange={(e) => updateEntry(selected.blockIdx, selected.entryIdx, 'diameter', e.target.value)}
                    />
                  </label>
                  <label>
                    Comprimento
                    <input
                      value={selectedEntry.length}
                      onChange={(e) => updateEntry(selected.blockIdx, selected.entryIdx, 'length', e.target.value)}
                    />
                  </label>
                  <label>
                    Formato
                    <input
                      value={selectedEntry.formato}
                      onChange={(e) => handleFormatoChange(e.target.value)}
                    />
                  </label>
                  </div>
                </div>
                <div className="shape-editor">
                  {selected && selectedEntry && (
                  <div className="partial-inputs">
                    {selectedEntry.dimensions.split('+').map((part, idx) => (
                      <label key={idx}>
                        {PARTIAL_LABELS[idx]}
                        <input
                          value={part}
                          onChange={(e) => handlePartialChange(idx, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                )}
                <div className="shape-preview">
                  {selected && selectedEntry ? (
                    <ShapePreview dimensions={selectedEntry.dimensions} formato={selectedEntry.formato} />
                  ) : (
                    <p className="no-data">Select an entry to preview its shape</p>
                  )}
                </div>
               
                
              </div>
               <div className="action-button">
                  <button
                    type="button"
                    className={`conferido-btn ${isCurrentConferido ? 'active' : ''}`}
                    onClick={handleConferir}
                    onFocus={handleConferir}
                  >
                    {isCurrentConferido ? 'Conferido' : 'Conferir'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
