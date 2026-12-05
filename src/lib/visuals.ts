import { hsl, isNeon, isViolet } from './pixels';
import { STATUS_LABELS } from './scoring';
import type { ScoredResult } from './types';

/**
 * Draws the screenshot onto a canvas. When `highlight` is true, renders a
 * crisp dark-slate X-Ray view while illuminating flagged purple/indigo/neon/lime
 * pixels in vivid vermilion (#ff3b1d).
 */
export function drawSlopPixelOverlay(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  highlight: boolean
): { flaggedPct: number } {
  const natW = img.naturalWidth || 1280;
  const natH = img.naturalHeight || 860;
  const maxW = 960;
  const scale = Math.min(1, maxW / natW);
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { flaggedPct: 0 };

  ctx.drawImage(img, 0, 0, w, h);
  if (!highlight) return { flaggedPct: 0 };

  const frame = ctx.getImageData(0, 0, w, h);
  const d = frame.data;
  let flagged = 0;
  const total = w * h;

  for (let p = 0; p < d.length; p += 4) {
    const r = d[p];
    const g = d[p + 1];
    const b = d[p + 2];
    const [hue, s, l] = hsl(r, g, b);
    const isAcidLime = hue >= 72 && hue <= 100 && s > 0.6 && l > 0.42 && l < 0.72;
    const isHit = isViolet(hue, s, l) || isNeon(s, l) || isAcidLime;

    if (isHit) {
      flagged++;
      d[p] = Math.min(255, Math.round(r * 0.2 + 255 * 0.8));
      d[p + 1] = Math.round(g * 0.2 + 59 * 0.8);
      d[p + 2] = Math.round(b * 0.2 + 29 * 0.8);
    } else {
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const tone = Math.round(18 + lum * 175);
      d[p] = tone;
      d[p + 1] = tone;
      d[p + 2] = Math.min(255, tone + 6);
    }
  }

  ctx.putImageData(frame, 0, 0);
  return { flaggedPct: Math.round((flagged / Math.max(1, total)) * 1000) / 10 };
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.split(' ');
  let line = '';
  let count = 0;
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      ctx.fillText(line, x, y + count * lineHeight);
      line = w;
      count++;
      if (count >= maxLines) return count;
    } else {
      line = candidate;
    }
  }
  if (line && count < maxLines) {
    ctx.fillText(line, x, y + count * lineHeight);
    count++;
  }
  return count;
}

export async function exportModernCardPng(opts: {
  name: string;
  receiptNo?: string;
  scanMeta?: string;
  result: ScoredResult;
  verdict: string;
  topFinding: string;
  footerNote?: string;
  img: HTMLImageElement | null;
  sansFamily: string;
  monoFamily: string;
}): Promise<'shared' | 'downloaded'> {
  const {
    name,
    receiptNo = '00001',
    scanMeta = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    result,
    verdict,
    footerNote = 'Thank you for not prompting and praying',
    sansFamily,
    monoFamily,
  } = opts;

  const scale = 2;
  const canvasW = 760;
  const padX = 76;
  const slotW = canvasW - padX * 2;
  const receiptX = padX + 24;
  const receiptW = slotW - 48;
  const innerPadX = 36;
  const contentW = receiptW - innerPadX * 2;

  const findings = result.list.slice(0, 12);
  const credits = result.credits.slice(0, 4);
  const lineCount = Math.max(1, findings.length + credits.length);
  const lineH = 26;

  // Dynamic height so long receipts never clip
  const receiptTop = 58;
  const bodyH =
    36 + // header
    64 + // target + meta
    24 + // top rule
    lineCount * lineH +
    28 + // divider
    54 + // points + credits
    84 + // double-ruled Slop score
    46 + // formula
    76 + // verdict line
    54; // footer + bottom breath
  const toothH = 11;
  const receiptH = bodyH + toothH;
  const canvasH = Math.max(760, receiptTop + receiptH + 64);

  const c = document.createElement('canvas');
  c.width = canvasW * scale;
  c.height = canvasH * scale;
  const x = c.getContext('2d')!;
  x.scale(scale, scale);

  // Cool newsprint backdrop
  x.fillStyle = '#ebeef0';
  x.fillRect(0, 0, canvasW, canvasH);

  // Subtle corner crop-marks on backdrop
  x.strokeStyle = 'rgba(24, 33, 63, 0.24)';
  x.lineWidth = 1.5;
  const cm = 24;
  const len = 14;
  // TL
  x.beginPath();
  x.moveTo(cm, cm + len);
  x.lineTo(cm, cm);
  x.lineTo(cm + len, cm);
  // TR
  x.moveTo(canvasW - cm - len, cm);
  x.lineTo(canvasW - cm, cm);
  x.lineTo(canvasW - cm, cm + len);
  // BL
  x.moveTo(cm, canvasH - cm - len);
  x.lineTo(cm, canvasH - cm);
  x.lineTo(cm + len, canvasH - cm);
  // BR
  x.moveTo(canvasW - cm - len, canvasH - cm);
  x.lineTo(canvasW - cm, canvasH - cm);
  x.lineTo(canvasW - cm, canvasH - cm - len);
  x.stroke();

  // Recessed printer slot at top
  x.fillStyle = '#dfe3e7';
  x.beginPath();
  x.roundRect(padX, receiptTop - 10, slotW, 14, 7);
  x.fill();
  x.strokeStyle = 'rgba(24, 33, 63, 0.22)';
  x.lineWidth = 1.2;
  x.stroke();

  // Serrated receipt paper path
  const drawReceiptPath = () => {
    const teeth = 26;
    const step = receiptW / teeth;
    const baseBottom = receiptTop + receiptH - toothH;
    x.beginPath();
    x.moveTo(receiptX, receiptTop);
    x.lineTo(receiptX + receiptW, receiptTop);
    x.lineTo(receiptX + receiptW, baseBottom);
    for (let i = teeth; i > 0; i--) {
      const rx = receiptX + i * step;
      x.lineTo(rx - step / 2, baseBottom + toothH);
      x.lineTo(rx - step, baseBottom);
    }
    x.closePath();
  };

  // Soft paper drop shadow
  x.save();
  x.shadowColor = 'rgba(24, 33, 63, 0.2)';
  x.shadowBlur = 32;
  x.shadowOffsetY = 14;
  drawReceiptPath();
  x.fillStyle = '#fcfcfb';
  x.fill();
  x.restore();

  // Clip inside receipt paper
  x.save();
  drawReceiptPath();
  x.clip();

  const left = receiptX + innerPadX;
  const right = receiptX + receiptW - innerPadX;
  let y = receiptTop + 34;

  // Header row: SlopOrNot | No. XXXXX
  x.font = `500 14px ${monoFamily}`;
  x.fillStyle = '#3a4463';
  x.textAlign = 'left';
  x.textBaseline = 'top';
  x.fillText('SlopOrNot', left, y);
  x.textAlign = 'right';
  x.fillText(`No. ${receiptNo}`, right, y);

  y += 26;
  const drawDashedRule = (yy: number) => {
    x.save();
    x.strokeStyle = 'rgba(24, 33, 63, 0.3)';
    x.lineWidth = 1;
    x.setLineDash([4, 4]);
    x.beginPath();
    x.moveTo(left, yy);
    x.lineTo(right, yy);
    x.stroke();
    x.restore();
  };
  drawDashedRule(y);

  // Target name & meta
  y += 18;
  x.textAlign = 'left';
  x.fillStyle = '#18213f';
  x.font = `600 28px ${sansFamily}`;
  const cleanName = name.length > 26 ? name.slice(0, 25) + '\u2026' : name;
  x.fillText(cleanName, left, y);

  y += 34;
  x.fillStyle = '#4f5975';
  x.font = `400 13px ${monoFamily}`;
  x.fillText(scanMeta, left, y);

  y += 28;
  drawDashedRule(y);
  y += 18;

  // Itemized lines with dotted leaders
  const drawItemLine = (label: string, ptsText: string, isCredit: boolean) => {
    x.font = `400 14px ${monoFamily}`;
    const trimmed = label.length > 34 ? label.slice(0, 33) + '\u2026' : label;
    const labelW = x.measureText(trimmed).width;
    x.font = `500 14px ${monoFamily}`;
    const ptsW = x.measureText(ptsText).width;

    x.textAlign = 'left';
    x.fillStyle = '#18213f';
    x.font = `400 14px ${monoFamily}`;
    x.fillText(trimmed, left, y);

    // Dotted leader
    const dotStart = left + labelW + 10;
    const dotEnd = right - ptsW - 10;
    if (dotEnd > dotStart + 8) {
      x.save();
      x.strokeStyle = 'rgba(24, 33, 63, 0.28)';
      x.lineWidth = 1;
      x.setLineDash([1.5, 4]);
      x.beginPath();
      x.moveTo(dotStart, y + 11);
      x.lineTo(dotEnd, y + 11);
      x.stroke();
      x.restore();
    }

    x.textAlign = 'right';
    x.font = `500 14px ${monoFamily}`;
    x.fillStyle = isCredit ? '#006b3f' : '#ad0f58';
    x.fillText(ptsText, right, y);
    y += lineH;
  };

  if (findings.length === 0 && credits.length === 0) {
    drawItemLine('No patterns triggered', '0', true);
  } else {
    for (const f of findings) {
      drawItemLine(f.label, `+${f.pts}`, false);
    }
    for (const cr of credits) {
      drawItemLine(cr.label, `-${cr.pts}`, true);
    }
  }

  y += 12;
  drawDashedRule(y);
  y += 16;

  // Points & Credits summary
  x.font = `400 14px ${monoFamily}`;
  x.fillStyle = '#3a4463';
  x.textAlign = 'left';
  x.fillText('Points', left, y);
  x.textAlign = 'right';
  x.font = `500 14px ${monoFamily}`;
  x.fillText(String(result.pts), right, y);

  y += 22;
  x.font = `400 14px ${monoFamily}`;
  x.textAlign = 'left';
  x.fillText('Credits', left, y);
  x.textAlign = 'right';
  x.font = `500 14px ${monoFamily}`;
  x.fillText(`-${result.minus}`, right, y);

  // Double-ruled Slop score
  y += 28;
  x.strokeStyle = '#18213f';
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(left, y);
  x.lineTo(right, y);
  x.stroke();

  y += 16;
  x.fillStyle = '#18213f';
  x.textAlign = 'left';
  x.font = `500 16px ${monoFamily}`;
  x.fillText('Slop score', left, y + 14);
  x.textAlign = 'right';
  x.font = `600 46px ${sansFamily}`;
  x.fillText(`${result.score}%`, right, y - 4);

  y += 56;
  x.beginPath();
  x.moveTo(left, y);
  x.lineTo(right, y);
  x.stroke();

  // Formula line
  y += 14;
  x.textAlign = 'left';
  x.fillStyle = '#4f5975';
  x.font = `400 12px ${monoFamily}`;
  const formula = `round(100 \u00d7 (1 \u2212 e^(\u2212max(0, ${result.pts} + 6 \u2212 ${result.minus}) / 32)))`;
  x.fillText(formula, left, y);

  // Verdict roast line
  y += 30;
  x.fillStyle = '#18213f';
  x.font = `600 18px ${sansFamily}`;
  const vLines = wrapLines(x, `\u201c${verdict}\u201d`, left, y, contentW, 24, 2);

  // Footer
  y += vLines * 24 + 18;
  x.textAlign = 'center';
  x.fillStyle = '#3a4463';
  x.font = `400 13px ${monoFamily}`;
  x.fillText(footerNote, receiptX + receiptW / 2, y);

  // Angled multiply-blended rubber stamp
  const stampWord =
    result.status === 'slop' ? 'Slop' : result.status === 'borderline' ? 'Maybe' : 'Not slop';
  const stampColor =
    result.status === 'slop' ? '#f0368a' : result.status === 'borderline' ? '#e2560b' : '#00995a';

  x.save();
  x.globalCompositeOperation = 'multiply';
  x.translate(receiptX + receiptW - 118, receiptTop + 94);
  x.rotate((-9 * Math.PI) / 180);

  x.font = `600 48px ${sansFamily}`;
  const tw = x.measureText(stampWord).width;
  const sw = tw + 36;
  const sh = 64;

  x.strokeStyle = stampColor;
  x.lineWidth = 4.5;
  x.beginPath();
  x.roundRect(-sw / 2, -sh / 2, sw, sh, 10);
  x.stroke();

  x.fillStyle = stampColor;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(stampWord, 0, 2);

  // Subtle halftone ink grain over stamp
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (let gx = -sw / 2; gx < sw / 2; gx += 7) {
    for (let gy = -sh / 2; gy < sh / 2; gy += 7) {
      if (((Math.round(gx) * 13 + Math.round(gy) * 7) & 3) === 0) {
        x.beginPath();
        x.arc(gx, gy, 1.3, 0, Math.PI * 2);
        x.fill();
      }
    }
  }
  x.restore();

  x.restore(); // end receipt clip

  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Could not generate PNG');

  const statusLabel = STATUS_LABELS[result.status];
  const fname = `slopornot-receipt-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
  const file = new File([blob], fname, { type: 'image/png' });

  if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: `${name}: ${result.score}% (${statusLabel}). ${verdict}` });
      return 'shared';
    } catch {
      // fallback
    }
  }

  const a = document.createElement('a');
  a.download = fname;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return 'downloaded';
}
