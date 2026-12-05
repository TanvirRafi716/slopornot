'use client';

import React, { useEffect, useRef } from 'react';

interface TrailPoint {
  x: number;
  y: number;
  born: number;
}

/**
 * Lightweight 60fps Risograph background canvas (zero grids, zero circles):
 * 1. Sparse architectural hairline proof-needles that magnetically rotate toward the cursor
 *    and tint riso pink (left / Slop) or riso blue (right / not?) within cursor range.
 * 2. A delicate 2-drum Risograph overprint ink ribbon (pink + offset blue) that trails
 *    pointer movement and fades cleanly like drying ink.
 */
export function RisoFieldCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });

    const pointer = { x: width * 0.5, y: height * 0.5, active: false };
    const trail: TrailPoint[] = [];

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;

      if (!reduced) {
        const now = performance.now();
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 4) {
          trail.push({ x: e.clientX, y: e.clientY, born: now });
          if (trail.length > 28) trail.shift();
        }
      }
    };

    const onLeave = () => {
      pointer.active = false;
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);

    let raf = 0;

    const draw = (now: number) => {
      ctx.clearRect(0, 0, width, height);

      // 1. Sparse magnetic hairline proof-needles (wider spacing on smaller screens)
      const step = width < 768 ? 84 : 76;
      const cols = Math.floor(width / step);
      const rows = Math.floor(height / step);
      const offX = (width - (cols - 1) * step) / 2;
      const offY = (height - (rows - 1) * step) / 2;
      const influenceRadius = 210;

      ctx.lineCap = 'round';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = offX + c * step;
          const y = offY + r * step;

          // Keep center band calm behind hero text & press chute
          const nx = (x / width - 0.5) * 2;
          const ny = (y / height - 0.5) * 2;
          const centerClear = Math.hypot(nx * 0.85, ny * 1.15);
          if (centerClear < 0.42 && !pointer.active) continue;

          const dx = pointer.x - x;
          const dy = pointer.y - y;
          const dist = Math.hypot(dx, dy);
          const prox = pointer.active && dist < influenceRadius ? 1 - dist / influenceRadius : 0;

          if (centerClear < 0.42 && prox < 0.25) continue;

          const baseAngle = -Math.PI / 4; // subtle editorial slash at rest
          const targetAngle = Math.atan2(dy, dx);
          const angle =
            prox > 0 && !reduced
              ? baseAngle + Math.atan2(Math.sin(targetAngle - baseAngle), Math.cos(targetAngle - baseAngle)) * prox
              : baseAngle;

          const halfLen = 4.5 + prox * 6;
          const isLeft = x < width * 0.5;

          if (prox > 0.08) {
            ctx.strokeStyle = isLeft
              ? `rgba(240, 54, 138, ${(0.12 + prox * 0.46).toFixed(3)})`
              : `rgba(43, 79, 224, ${(0.12 + prox * 0.46).toFixed(3)})`;
            ctx.lineWidth = 1.1 + prox * 0.7;
          } else {
            ctx.strokeStyle = 'rgba(24, 33, 63, 0.11)';
            ctx.lineWidth = 1;
          }

          const cos = Math.cos(angle) * halfLen;
          const sin = Math.sin(angle) * halfLen;
          ctx.beginPath();
          ctx.moveTo(x - cos, y - sin);
          ctx.lineTo(x + cos, y + sin);
          ctx.stroke();
        }
      }

      // 2. Two-drum Risograph overprint ink ribbon trail (pink + offset blue)
      if (!reduced && trail.length > 1) {
        const life = 420;
        while (trail.length > 0 && now - trail[0].born > life) {
          trail.shift();
        }

        for (let i = 1; i < trail.length; i++) {
          const p0 = trail[i - 1];
          const p1 = trail[i];
          const age = 1 - (now - p1.born) / life;
          if (age <= 0) continue;

          const alpha = age * age * 0.45;
          const lineW = 1.2 + age * 1.4;

          // Drum 1: Riso Pink
          ctx.strokeStyle = `rgba(240, 54, 138, ${alpha.toFixed(3)})`;
          ctx.lineWidth = lineW;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          // Drum 2: Riso Blue (offset 3px like real riso misregistration)
          ctx.strokeStyle = `rgba(43, 79, 224, ${(alpha * 0.85).toFixed(3)})`;
          ctx.lineWidth = lineW;
          ctx.beginPath();
          ctx.moveTo(p0.x + 3, p0.y - 2);
          ctx.lineTo(p1.x + 3, p1.y - 2);
          ctx.stroke();
        }
      }

      if (!reduced) {
        raf = requestAnimationFrame(draw);
      }
    };

    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return <canvas ref={canvasRef} className="riso-field-canvas" aria-hidden="true" />;
}
