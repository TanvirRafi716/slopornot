'use client';

import React, { useEffect, useRef, useState } from 'react';
import { drawSlopPixelOverlay } from '@/lib/visuals';

interface PixelSplitStageProps {
  img: HTMLImageElement;
  domainName: string;
}

const VIEW_MODES = [
  { id: 'clean', label: 'Original' },
  { id: 'split', label: 'Split X-Ray' },
  { id: 'flags', label: 'Heatmap' },
] as const;

type ViewMode = (typeof VIEW_MODES)[number]['id'];

export function PixelSplitStage({ img, domainName }: PixelSplitStageProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [splitPct, setSplitPct] = useState(88);
  const [dragging, setDragging] = useState(false);
  const [flaggedPct, setFlaggedPct] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const cleanCanvasRef = useRef<HTMLCanvasElement>(null);
  const flagCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (cleanCanvasRef.current) {
      drawSlopPixelOverlay(cleanCanvasRef.current, img, false);
    }
    if (flagCanvasRef.current) {
      const { flaggedPct: pct } = drawSlopPixelOverlay(flagCanvasRef.current, img, true);
      setFlaggedPct(pct);
    }

    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSplitPct(50);
      return;
    }

    setSplitPct(88);
    let raf = 0;
    const t0 = performance.now();
    const duration = 680;

    const animateSweep = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      setSplitPct(Math.round(88 + (50 - 88) * eased));
      if (p < 1) raf = requestAnimationFrame(animateSweep);
    };

    const delay = setTimeout(() => {
      raf = requestAnimationFrame(animateSweep);
    }, 120);

    return () => {
      clearTimeout(delay);
      cancelAnimationFrame(raf);
    };
  }, [img]);

  const updateSplitFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const raw = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(4, Math.min(96, Math.round(raw * 10) / 10)));
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => updateSplitFromClientX(e.clientX);
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging]);

  const modeIdx = VIEW_MODES.findIndex((m) => m.id === viewMode);
  const clipPercent = viewMode === 'clean' ? 100 : viewMode === 'flags' ? 0 : splitPct;

  return (
    <div className="viewport-stage">
      <div className="viewport-toolbar">
        <div className="toolbar-left">
          <span className="toolbar-lens-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="1.5" y="2.5" width="11" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
              <path d="M7 2.5V11.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.5" />
            </svg>
          </span>
          <span className="viewport-target">{domainName}</span>
        </div>

        <div className="seg-pills" role="group" aria-label="Viewport view mode">
          <span
            className="seg-pill-glider"
            aria-hidden="true"
            style={{ transform: `translateX(${modeIdx * 100}%)` }}
          />
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="seg-pill-btn"
              aria-pressed={viewMode === m.id}
              onClick={() => setViewMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={containerRef}
        className={`viewport-canvas-stage ${viewMode === 'split' ? 'is-draggable' : ''} ${
          dragging ? 'is-dragging' : ''
        }`}
        onPointerDown={(e) => {
          if (viewMode !== 'split') return;
          setDragging(true);
          updateSplitFromClientX(e.clientX);
        }}
      >
        <canvas
          ref={flagCanvasRef}
          className="viewport-canvas"
          aria-label={`Pixel heatmap of ${domainName}`}
        />

        <div
          className={`viewport-clean-clip ${!dragging ? 'is-smooth' : ''}`}
          style={{ clipPath: `inset(0 ${100 - clipPercent}% 0 0)` }}
        >
          <canvas
            ref={cleanCanvasRef}
            className="viewport-canvas"
            aria-label={`Original screenshot of ${domainName}`}
          />
        </div>

        {viewMode === 'split' && (
          <div
            className="split-line"
            style={{ left: `${splitPct}%` }}
            role="slider"
            aria-label="Drag to compare original screenshot and flagged pixels"
            aria-valuemin={4}
            aria-valuemax={96}
            aria-valuenow={Math.round(splitPct)}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplitPct((p) => Math.max(4, p - 4));
              if (e.key === 'ArrowRight') setSplitPct((p) => Math.min(96, p + 4));
            }}
          >
            <span className="split-knob" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M4 3L1.5 6L4 9M8 3L10.5 6L8 9"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </div>
        )}

        <span className="vp-badge vp-badge-left">
          <span>{viewMode === 'flags' ? 'Heatmap full' : 'Original'}</span>
          {viewMode !== 'flags' && <b className="vp-badge-num">{Math.round(clipPercent)}%</b>}
        </span>
        <span className="vp-badge vp-badge-right">
          <span>Flagged pixels</span>
          <b className="vp-badge-num">{flaggedPct}%</b>
        </span>
      </div>
    </div>
  );
}
