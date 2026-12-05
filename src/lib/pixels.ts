import type { Finding } from './types';

export function hsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

export const isViolet = (h: number, s: number, l: number): boolean =>
  h >= 235 && h <= 300 && s > 0.35 && l > 0.2 && l < 0.85;

export const isNeon = (s: number, l: number): boolean =>
  s > 0.75 && l > 0.42 && l < 0.72;

export function analyzePixels(img: HTMLImageElement): Finding[] {
  if (!img.naturalWidth || !img.naturalHeight) return [];

  const W = 200;
  const srcH = Math.min(img.naturalHeight, img.naturalWidth * 0.68);
  const H = Math.max(1, Math.round((W * srcH) / img.naturalWidth));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  ctx.drawImage(img, 0, 0, img.naturalWidth, srcH, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const total = W * H;

  let sat = 0;
  let violet = 0;
  let lime = 0;
  let neon = 0;
  let dark = 0;

  for (let p = 0; p < d.length; p += 4) {
    const [h, s, l] = hsl(d[p], d[p + 1], d[p + 2]);
    if (l < 0.16) dark++;
    if (s > 0.35 && l > 0.2 && l < 0.85) {
      sat++;
      if (h >= 235 && h <= 300) violet++;
    }
    if (h >= 72 && h <= 100 && s > 0.6 && l > 0.42 && l < 0.72) lime++;
    if (isNeon(s, l)) neon++;
  }

  const findings: Finding[] = [];
  const pct = (v: number) => Math.round(v * 100);
  const add = (key: string, label: string, pts: number, roast: string, why: string, note: string) => {
    findings.push({
      cat: 'visual',
      key,
      label,
      pts: Math.round(pts),
      roast,
      why,
      quotes: [{ note }],
    });
  };

  if (sat / total > 0.015 && violet / sat > 0.4) {
    add(
      'purple',
      'Purple / indigo',
      Math.min(16, 6 + (violet / sat) * 12),
      'Purple again. The official colour of "we just raised a seed round."',
      'Indigo and violet are the default accents of Tailwind UI and most AI generators, so they read as unchosen.',
      `${pct(violet / sat)}% of the colour above the fold is purple or indigo`
    );
  }

  if (lime / total > 0.002 && lime / total < 0.2) {
    add(
      'lime',
      'Acid lime accent',
      7,
      'Acid lime buttons. The AI template’s favourite highlighter.',
      'Neon lime pills on a plain page are a stock accent of generated templates.',
      `${((lime / total) * 100).toFixed(1)}% acid lime above the fold`
    );
  }

  if (dark / total > 0.5 && neon / total > 0.006) {
    add(
      'darkneon',
      'Dark mode + neon',
      7,
      'Near-black with one neon accent. The startup starter pack lives on.',
      'A dark page with a single glowing accent is the most copied look of the AI era.',
      `${pct(dark / total)}% near-black, ${((neon / total) * 100).toFixed(1)}% neon`
    );
  }

  return findings;
}
