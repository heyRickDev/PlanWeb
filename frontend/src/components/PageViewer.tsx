import { useRef, useState, useEffect, useCallback } from 'react';
import type { UploadResponse } from '../types';
import type { CropJob } from '../App';
import './PageViewer.css';

interface Props {
  page: UploadResponse;
  jobs: CropJob[];
  conferidos: Set<string>;
  onAddJob: (crop: { x: number; y: number; width: number; height: number }) => void;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.5;

export default function PageViewer({ page, jobs, conferidos, onAddJob }: Props) {
  const imgRef = useRef<HTMLImageElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [baseSize, setBaseSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const w = baseSize ? baseSize.w * zoom : 0;
  const h = baseSize ? baseSize.h * zoom : 0;
  const scaleX = baseSize ? page.width / (baseSize.w * zoom) : 1;
  const scaleY = baseSize ? page.height / (baseSize.h * zoom) : 1;

  const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

  useEffect(() => {
    setRect(null);
    setMenu(null);
  }, [page.page_id]);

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

  const handleMouseDown = (e: React.MouseEvent<HTMLImageElement>) => {
    if (e.button !== 0) return;
    const bounds = imgRef.current!.getBoundingClientRect();
    setDragStart({ x: e.clientX - bounds.left, y: e.clientY - bounds.top });
    setRect(null);
    setMenu(null);
  };

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragStart || !imgRef.current) return;
      const bounds = imgRef.current.getBoundingClientRect();
      const cx = e.clientX - bounds.left;
      const cy = e.clientY - bounds.top;
      setRect({
        x: Math.min(dragStart.x, cx),
        y: Math.min(dragStart.y, cy),
        w: Math.abs(cx - dragStart.x),
        h: Math.abs(cy - dragStart.y),
      });
    },
    [dragStart],
  );

  const handleMouseUp = useCallback(() => {
    setDragStart((prev) => {
      if (prev !== null) {
        setRect((currentRect) => {
          if (!currentRect || currentRect.w <= 2 || currentRect.h <= 2) {
            return null;
          }
          return currentRect;
        });
      }
      return null;
    });
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  const closeMenu = () => setMenu(null);

  const handleSelectAll = () => {
    onAddJob({ x: 0, y: 0, width: page.width, height: page.height });
    setRect(null);
    closeMenu();
  };

  const handleAddToQueue = () => {
    if (!rect || !baseSize) return;
    onAddJob({
      x: Math.round(rect.x * scaleX),
      y: Math.round(rect.y * scaleY),
      width: Math.round(rect.w * scaleX),
      height: Math.round(rect.h * scaleY),
    });
    setRect(null);
    closeMenu();
  };

  const handleUndoSelection = () => {
    setRect(null);
    closeMenu();
  };

  const marks: { x: number; y: number; number: string }[] = [];
  if (baseSize) {
    for (const job of jobs) {
      if (job.status !== 'done' || !job.result) continue;
      job.result.blocks.forEach((block, bi) => {
        block.entries.forEach((entry, ei) => {
          if (!conferidos.has(`${job.id}:${bi}:${ei}`)) return;
          const pageX = job.crop.x + (entry.x / 1000) * job.crop.width;
          const pageY = job.crop.y + (entry.y / 1000) * job.crop.height;
          marks.push({ x: pageX / scaleX, y: pageY / scaleY, number: entry.number });
        });
      });
    }
  }

  return (
    <div className="page-viewer">
      <div className="viewport" ref={viewportRef}>
        <div
          className="image-wrapper"
          style={baseSize ? { width: w, height: h } : undefined}
        >
          <img
            ref={imgRef}
            className="page-image"
            src={`data:image/png;base64,${page.image_base64}`}
            alt="Page 1"
            draggable={false}
            onMouseDown={handleMouseDown}
            onContextMenu={handleContextMenu}
            onLoad={(e) => {
              const el = e.currentTarget;
              setBaseSize({ w: el.clientWidth, h: el.clientHeight });
            }}
          />
          {rect && (
            <div
              className="crop-overlay current"
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.w,
                height: rect.h,
              }}
            />
          )}
          {baseSize && jobs.map((job, i) => {
            const dx = job.crop.x / scaleX;
            const dy = job.crop.y / scaleY;
            const dw = job.crop.width / scaleX;
            const dh = job.crop.height / scaleY;
            return (
              <div key={job.id} className={`crop-overlay queued status-${job.status}`} style={{ left: dx, top: dy, width: dw, height: dh }}>
                <span className="crop-label">{i + 1}</span>
              </div>
            );
          })}
          {marks.map((m, i) => (
            <div key={i} className="confirm-mark-wrap" style={{ left: m.x, top: m.y }}>
              <span className="confirm-mark-label">{m.number}</span>
              <span className="confirm-mark" />
            </div>
          ))}
        </div>
      </div>
      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }}>
          <button onClick={handleSelectAll}>Select all</button>
          <button onClick={handleAddToQueue} disabled={!rect}>
            Add to queue
          </button>
          <button onClick={handleUndoSelection} disabled={!rect}>
            Undo last selection
          </button>
        </div>
      )}
    </div>
  );
}
