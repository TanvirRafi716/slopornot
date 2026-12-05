'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { PixelSplitStage } from '@/components/PixelSplitStage';
import { RisoFieldCanvas } from '@/components/RisoFieldCanvas';
import { analyzeMarkup, extractBodyText, extractPageDigest } from '@/lib/analyzer';
import { analyzeCode, SAMPLE_SLOP_CODE } from '@/lib/code-analyzer';
import { analyzePixels } from '@/lib/pixels';
import {
  CATEGORY_LABELS,
  clipText,
  formatMarkdownReport,
  formatQuoteText,
  getRoastPool,
  scoreFindings,
  STATUS_LABELS,
} from '@/lib/scoring';
import type {
  AiRoastItem,
  AiRoastResponse,
  AnalyzeApiResponse,
  Category,
  ScoredResult,
} from '@/lib/types';
import { exportModernCardPng } from '@/lib/visuals';

const MODES = [
  { id: 'url', label: 'URL' },
  { id: 'shot', label: 'Image' },
  { id: 'code', label: 'Diff / Text' },
] as const;

type AuditMode = (typeof MODES)[number]['id'];

const MODE_NOUNS: Record<AuditMode, string> = {
  url: 'URL',
  shot: 'Screenshot',
  code: 'Diff / Text',
};

const SAMPLE_SLOP_COPY = `In today's fast-paced digital landscape, it's not just about building software — it's about unlocking seamless, game-changing synergy. 🚀✨

Let's delve into how our cutting-edge platform empowers teams to elevate their workflows — fostering a transformative tapestry of innovation. 💡🔥`;

const STAMP_WORDS: Record<ScoredResult['status'], string> = {
  slop: 'Slop',
  borderline: 'Maybe',
  'not-slop': 'Not slop',
};

const SAMPLE_DOMAINS = ['lovable.dev', 'vercel.com', 'stripe.com'];
type LedgerFilter = 'all' | Category | 'credits';

interface AuditRecord {
  id: number;
  name: string;
  mode: AuditMode;
  result: ScoredResult;
  source?: string;
  markupKb?: number;
  words?: number;
  fromBundle?: boolean;
  codeMeta?: { language: string; isDiff: boolean; linesCount: number };
  img: HTMLImageElement | null;
  previewUrl?: string | null;
  aiVerdict: string | null;
  aiRoasts: AiRoastItem[] | null;
  aiFix: string | null;
  aiModel: string | null;
  aiLoading: boolean;
}

function runWithTransition(update: () => void, onDone?: () => void) {
  if (
    typeof document !== 'undefined' &&
    'startViewTransition' in document &&
    typeof document.startViewTransition === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    const transition = document.startViewTransition(() => {
      flushSync(update);
    });
    if (onDone) transition.finished.finally(onDone);
    return;
  }
  update();
  if (onDone) onDone();
}

function getAppFonts() {
  const styles = getComputedStyle(document.documentElement);
  const sans = styles.getPropertyValue('--font-sans').trim() || 'system-ui, sans-serif';
  const mono = styles.getPropertyValue('--font-mono').trim() || 'ui-monospace, monospace';
  return {
    sansFamily: `${sans}, ui-sans-serif, system-ui, sans-serif`,
    monoFamily: `${mono}, ui-monospace, monospace`,
  };
}

function loadHtmlImage(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function extractDomainPreview(raw: string): string | null {
  const cleaned = raw.trim().replace(/^https?:\/\//i, '').split('/')[0];
  if (cleaned && cleaned.includes('.') && cleaned.length >= 4) {
    return cleaned;
  }
  return null;
}

export function SlopAuditApp() {
  const [mode, setMode] = useState<AuditMode>('url');
  const [urlInput, setUrlInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [stepLabel, setStepLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isDrag, setIsDrag] = useState(false);
  const [audit, setAudit] = useState<AuditRecord | null>(null);
  const [history, setHistory] = useState<AuditRecord[]>([]);
  const [displayScore, setDisplayScore] = useState(0);
  const [tone, setTone] = useState<'roast' | 'serious'>('roast');
  const [roastIdx, setRoastIdx] = useState(0);
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [mathOpen, setMathOpen] = useState(false);
  const [copyDone, setCopyDone] = useState(false);
  const [exportDone, setExportDone] = useState(false);

  const urlRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cmdCardRef = useRef<HTMLDivElement>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const objectUrlRef = useRef('');
  const appRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const lastPointerRef = useRef<{ x: number; t: number } | null>(null);
  const misTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenRef = useRef(0);

  const pushAudit = useCallback((record: AuditRecord) => {
    runWithTransition(
      () => {
        setAudit(record);
        setRoastIdx(0);
        setMathOpen(false);
        setHistory((prev) => {
          const filtered = prev.filter(
            (item) => item.name !== record.name || item.mode !== record.mode
          );
          return [record, ...filtered].slice(0, 5);
        });
      },
      () => {
        resultsHeadingRef.current?.focus({ preventScroll: true });
      }
    );
  }, []);

  useEffect(() => {
    if (!audit) {
      setDisplayScore(0);
      return;
    }
    const target = audit.result.score;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayScore(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 620);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayScore(Math.round(eased * target));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [audit?.id]);

  const fetchSecondOpinion = useCallback(
    async (
      token: number,
      siteName: string,
      inputMode: AuditMode,
      scored: ScoredResult,
      pageDigest: AnalyzeApiResponse['pageDigest']
    ) => {
      try {
        const res = await fetch('/api/roast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            site: siteName,
            mode: inputMode,
            score: scored.score,
            findings: scored.list.slice(0, 10).map((f) => ({
              pattern: f.label,
              points: f.pts,
              evidence: f.quotes.map((q) => clipText(typeof q === 'string' ? q : q.note, 120)),
            })),
            credits: scored.credits.map((c) => c.label),
            pageDigest,
          }),
        });
        if (!res.ok) throw new Error('roast failed');
        const data = (await res.json()) as AiRoastResponse;
        if (tokenRef.current !== token) return;
        setAudit((prev) => {
          if (!prev) return prev;
          if (!data.available || !data.verdict || !data.roasts?.length) {
            return { ...prev, aiLoading: false };
          }
          return {
            ...prev,
            aiVerdict: data.verdict,
            aiRoasts: data.roasts,
            aiFix: data.fix || null,
            aiModel: data.model || null,
            aiLoading: false,
          };
        });
      } catch {
        if (tokenRef.current !== token) return;
        setAudit((prev) => (prev ? { ...prev, aiLoading: false } : prev));
      }
    },
    []
  );

  const runUrlAudit = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        setErrorMsg('Enter a URL.');
        return;
      }

      setErrorMsg('');
      setBusy(true);
      setStepLabel('Fetching DOM');
      setFilter('all');

      const stepTimer1 = setTimeout(() => setStepLabel('Rendering viewport'), 750);
      const stepTimer2 = setTimeout(() => setStepLabel('Scanning patterns'), 1900);

      try {
        let clientHtml = '';
        let clientJinaHtml = '';
        let clientScreenshotUrl = '';
        try {
          const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
          const parsed = new URL(normalized);
          if (
            parsed.hostname.includes('.') &&
            !/^(localhost|127\.|10\.|192\.168\.)/i.test(parsed.hostname)
          ) {
            const baseMl =
              'https://api.microlink.io/?url=' +
              encodeURIComponent(parsed.href) +
              '&screenshot=true&meta=false&viewport.width=1280&viewport.height=860';

            const fetchMl = async (u: string, ms: number) => {
              const ctrl = new AbortController();
              const tid = setTimeout(() => ctrl.abort(), ms);
              try {
                const r = await fetch(u, { signal: ctrl.signal });
                if (!r.ok) return { statusCode: r.status, json: null };
                const json = (await r.json()) as {
                  status?: string;
                  data?: { html?: string; screenshot?: { url?: string } };
                };
                return { statusCode: r.status, json };
              } finally {
                clearTimeout(tid);
              }
            };

            const fetchJina = async () => {
              const ctrl = new AbortController();
              const tid = setTimeout(() => ctrl.abort(), 18000);
              try {
                const r = await fetch(`https://r.jina.ai/${parsed.href}`, {
                  signal: ctrl.signal,
                  headers: { 'X-Return-Format': 'html' },
                });
                return r.ok ? await r.text() : '';
              } finally {
                clearTimeout(tid);
              }
            };

            const [mlSettled, jinaSettled] = await Promise.allSettled([
              (async () => {
                const first = await fetchMl(
                  `${baseMl}&data.html.selector=html&data.html.attr=html`,
                  30000
                );
                if (first.json?.status === 'success') {
                  return {
                    html: first.json.data?.html || '',
                    imgUrl: first.json.data?.screenshot?.url || '',
                  };
                }
                if (first.statusCode !== 429) {
                  const second = await fetchMl(baseMl, 25000);
                  if (second.json?.status === 'success') {
                    return { html: '', imgUrl: second.json.data?.screenshot?.url || '' };
                  }
                }
                return { html: '', imgUrl: '' };
              })(),
              fetchJina(),
            ]);

            if (mlSettled.status === 'fulfilled') {
              clientHtml = mlSettled.value.html;
              clientScreenshotUrl = mlSettled.value.imgUrl;
            }
            if (jinaSettled.status === 'fulfilled') {
              clientJinaHtml = jinaSettled.value;
            }
          }
        } catch {
          // fallback seamlessly to server-side fetch
        }

        let data: (AnalyzeApiResponse & { error?: string }) | null = null;
        let apiOk = false;
        try {
          const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: trimmed,
              clientHtml: clientHtml || undefined,
              clientJinaHtml: clientJinaHtml || undefined,
              clientScreenshotUrl: clientScreenshotUrl || undefined,
            }),
          });
          if (res.ok) {
            data = (await res.json()) as AnalyzeApiResponse & { error?: string };
            apiOk = true;
          } else if (res.status !== 404 && res.status !== 405) {
            data = (await res.json().catch(() => null)) as (AnalyzeApiResponse & { error?: string }) | null;
          }
        } catch {
          // Static host (e.g. GitHub Pages) — fall back to client-side analysis below
        }

        clearTimeout(stepTimer1);
        clearTimeout(stepTimer2);

        if (!apiOk) {
          const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
          const parsed = new URL(normalized);

          // Fetch raw HTML via CORS-enabled proxy when running on a static host (GitHub Pages)
          let proxyHtml = '';
          if (clientHtml.length < 500 && clientJinaHtml.length < 500) {
            try {
              const ctrl = new AbortController();
              const tid = setTimeout(() => ctrl.abort(), 12000);
              const pr = await fetch(
                `https://api.allorigins.win/raw?url=${encodeURIComponent(parsed.href)}`,
                { signal: ctrl.signal }
              );
              clearTimeout(tid);
              if (pr.ok) proxyHtml = await pr.text();
            } catch {
              proxyHtml = '';
            }
          }

          const candidates = [clientHtml, clientJinaHtml, proxyHtml].filter(Boolean);
          const bestHtml = candidates.sort(
            (a, b) => extractBodyText(b).length - extractBodyText(a).length
          )[0] || '';
          const combinedRaw = candidates.join('\n');

          // Extract inline <style> blocks so CSS-based slop checks still run
          const inlineCss = [...combinedRaw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)]
            .map((m) => m[1])
            .join('\n');

          const fallbackShot =
            clientScreenshotUrl ||
            `https://image.thum.io/get/wait/2/width/1280/crop/860/noanimate/${parsed.href}`;

          const analyzed = bestHtml
            ? analyzeMarkup({
                html: bestHtml,
                raw: combinedRaw,
                css: inlineCss,
              })
            : { findings: [], credits: [], fromBundle: false, words: 0 };

          data = {
            host: parsed.hostname.replace(/^www\./, ''),
            url: parsed.href,
            source: clientHtml ? 'rendered' : proxyHtml ? 'direct' : 'static',
            markupKb: Math.round(bestHtml.length / 1024),
            findings: analyzed.findings,
            credits: analyzed.credits,
            fromBundle: analyzed.fromBundle,
            words: analyzed.words,
            screenshotDataUrl: fallbackShot,
            pageDigest: bestHtml ? extractPageDigest(bestHtml) : null,
          };
        }

        if (!data) {
          setBusy(false);
          setStepLabel('');
          setErrorMsg('Could not inspect this URL. Try an image.');
          return;
        }

        setStepLabel('Scoring');
        let img: HTMLImageElement | null = null;
        const thumFallback = data.url
          ? `https://image.thum.io/get/wait/2/width/1280/crop/860/noanimate/${data.url}`
          : null;
        const previewUrl: string | null = data.screenshotDataUrl || thumFallback;

        // Try loading for pixel X-ray when data URL (server-proxied) or CORS-capable CDN
        if (data.screenshotDataUrl) {
          const isDataUrl = data.screenshotDataUrl.startsWith('data:');
          const isMicrolink = data.screenshotDataUrl.includes('microlink.io');
          if (isDataUrl || isMicrolink) {
            img = await loadHtmlImage(
              data.screenshotDataUrl,
              isDataUrl ? undefined : 'anonymous'
            ).catch(() => null);
          }
        }

        const pixelFindings = img ? analyzePixels(img) : [];
        const scored = scoreFindings([...data.findings, ...pixelFindings], data.credits);
        const token = ++tokenRef.current;

        setBusy(false);
        setStepLabel('');
        pushAudit({
          id: token,
          name: data.host,
          mode: 'url',
          result: scored,
          source: data.source,
          markupKb: data.markupKb,
          words: data.words,
          fromBundle: data.fromBundle,
          img,
          previewUrl,
          aiVerdict: null,
          aiRoasts: null,
          aiFix: null,
          aiModel: null,
          aiLoading: true,
        });

        requestAnimationFrame(() => {
          resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        fetchSecondOpinion(token, data.host, 'url', scored, data.pageDigest);
      } catch {
        clearTimeout(stepTimer1);
        clearTimeout(stepTimer2);
        setBusy(false);
        setStepLabel('');
        setErrorMsg('Network error. Try again.');
      }
    },
    [fetchSecondOpinion, pushAudit]
  );

  const runFileAudit = useCallback(
    async (file: File | undefined) => {
      if (busy || !file) return;
      if (!file.type.startsWith('image/')) {
        setErrorMsg('Use PNG, JPG, or WebP.');
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        setErrorMsg('Max 12 MB.');
        return;
      }

      setErrorMsg('');
      setBusy(true);
      setStepLabel('Scanning pixels');
      setFilter('all');

      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      const objUrl = URL.createObjectURL(file);
      objectUrlRef.current = objUrl;
      const cleanName = (file.name || 'screenshot').replace(/\.[^.]+$/, '');

      try {
        const img = await loadHtmlImage(objUrl);
        const pixelFindings = analyzePixels(img);
        const scored = scoreFindings(pixelFindings, []);
        const token = ++tokenRef.current;

        setBusy(false);
        setStepLabel('');
        pushAudit({
          id: token,
          name: cleanName,
          mode: 'shot',
          result: scored,
          img,
          aiVerdict: null,
          aiRoasts: null,
          aiFix: null,
          aiModel: null,
          aiLoading: true,
        });

        requestAnimationFrame(() => {
          resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        fetchSecondOpinion(token, cleanName, 'shot', scored, null);
      } catch {
        setBusy(false);
        setStepLabel('');
        setErrorMsg('Could not decode image.');
      }
    },
    [busy, fetchSecondOpinion, pushAudit]
  );

  const runCodeAudit = useCallback(
    (rawCode: string) => {
      if (rawCode.trim().length < 10) {
        setErrorMsg('Paste code or a git diff.');
        return;
      }
      setErrorMsg('');
      setFilter('all');

      const analyzed = analyzeCode(rawCode);
      const scored = scoreFindings(analyzed.findings, analyzed.credits);
      const name = analyzed.isDiff
        ? `git diff (${analyzed.language})`
        : analyzed.language === 'Copy'
          ? 'Pasted copy'
          : `${analyzed.language} snippet`;
      const token = ++tokenRef.current;

      pushAudit({
        id: token,
        name,
        mode: 'code',
        result: scored,
        codeMeta: {
          language: analyzed.language,
          isDiff: analyzed.isDiff,
          linesCount: analyzed.linesCount,
        },
        img: null,
        aiVerdict: null,
        aiRoasts: null,
        aiFix: null,
        aiModel: null,
        aiLoading: true,
      });

      requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      fetchSecondOpinion(token, name, 'code', scored, null);
    },
    [fetchSecondOpinion, pushAudit]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        setMode('url');
        setTimeout(() => urlRef.current?.focus(), 0);
      }
    };
    const onDragOver = (e: DragEvent) => e.preventDefault();
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (f && f.type.startsWith('image/')) {
        setMode('shot');
        runFileAudit(f);
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (f) {
        e.preventDefault();
        setMode('shot');
        runFileAudit(f);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, [runFileAudit]);

  useEffect(() => {
    const app = appRef.current;
    if (!app || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.45;
    let curX = targetX;
    let curY = targetY;
    let active = false;
    let raf = 0;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!active) {
        active = true;
        app.classList.add('has-pointer');
      }
    };

    const onLeave = () => {
      active = false;
      app.classList.remove('has-pointer');
      targetX = window.innerWidth * 0.5;
      targetY = window.innerHeight * 0.45;
    };

    const tick = () => {
      curX += (targetX - curX) * 0.14;
      curY += (targetY - curY) * 0.14;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const mx = (curX / w - 0.5) * 2;
      const my = (curY / h - 0.5) * 2;

      app.style.setProperty('--px', `${curX.toFixed(1)}px`);
      app.style.setProperty('--py', `${curY.toFixed(1)}px`);
      app.style.setProperty('--mx', mx.toFixed(3));
      app.style.setProperty('--my', my.toFixed(3));
      raf = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  const handleStagePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = stageRef.current;
    if (!el || audit || busy) return;
    const rect = el.getBoundingClientRect();
    const xFrac = (e.clientX - rect.left) / rect.width;
    const lean = Math.max(-1, Math.min(1, (0.5 - xFrac) * 2));
    const leanStr = lean.toFixed(3);
    el.style.setProperty('--lean', leanStr);
    appRef.current?.style.setProperty('--lean', leanStr);

    const prev = lastPointerRef.current;
    const now = performance.now();
    if (prev) {
      const dt = Math.max(1, now - prev.t);
      const speed = Math.abs(e.clientX - prev.x) / dt;
      el.style.setProperty('--mis', `${Math.min(0.1, 0.03 + speed * 0.025).toFixed(3)}em`);
    }
    lastPointerRef.current = { x: e.clientX, t: now };
    if (misTimerRef.current) clearTimeout(misTimerRef.current);
    misTimerRef.current = setTimeout(() => el.style.setProperty('--mis', '0.03em'), 140);
  };

  const handleStagePointerLeave = () => {
    const el = stageRef.current;
    if (!el || audit) return;
    el.style.setProperty('--lean', '0');
    appRef.current?.style.setProperty('--lean', '0');
    el.style.setProperty('--mis', '0.03em');
    lastPointerRef.current = null;
  };

  const handleCopyMarkdown = async () => {
    if (!audit) return;
    const md = formatMarkdownReport(audit.name, audit.result, {
      verdict: audit.aiVerdict || undefined,
      roasts: audit.aiRoasts || undefined,
      fix: audit.aiFix || undefined,
    });
    await navigator.clipboard.writeText(md);
    setCopyDone(true);
    setTimeout(() => setCopyDone(false), 1600);
  };

  const handleExportPng = async () => {
    if (!audit) return;
    const { sansFamily, monoFamily } = getAppFonts();
    const topFinding =
      audit.aiRoasts?.[0]?.line ||
      audit.result.list[0]?.roast ||
      'No major AI patterns triggered.';

    await exportModernCardPng({
      name: audit.name,
      receiptNo: String(audit.id).padStart(5, '0').slice(-5),
      scanMeta: `${MODE_NOUNS[audit.mode]} scan, ${receiptDate}`,
      result: audit.result,
      verdict: displayedVerdict,
      topFinding,
      footerNote:
        tone === 'serious'
          ? 'Pattern evidence, not intent'
          : 'Thank you for not prompting and praying',
      img: audit.img,
      sansFamily,
      monoFamily,
    });
    setExportDone(true);
    setTimeout(() => setExportDone(false), 1600);
  };

  const handleReset = () => {
    tokenRef.current += 1;
    runWithTransition(() => {
      setAudit(null);
      setErrorMsg('');
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (mode === 'url') {
      urlRef.current?.focus({ preventScroll: true });
      urlRef.current?.select();
    }
  };

  const handleFilterChange = (next: LedgerFilter) => {
    runWithTransition(() => setFilter(next));
  };

  const modeIdx = MODES.findIndex((m) => m.id === mode);
  const typedDomain = useMemo(() => extractDomainPreview(urlInput), [urlInput]);

  const roastPool = useMemo(() => {
    if (!audit) return [];
    const base = getRoastPool(audit.result.score, audit.mode);
    return audit.aiVerdict ? [audit.aiVerdict, ...base] : base;
  }, [audit]);

  const displayedVerdict = useMemo(() => {
    if (!audit) return '';
    if (tone === 'serious') {
      return `${audit.result.score}% (${STATUS_LABELS[audit.result.status]})`;
    }
    if (roastPool.length > 0) {
      return roastPool[roastIdx % roastPool.length];
    }
    return audit.aiVerdict || audit.result.verdict;
  }, [audit, tone, roastPool, roastIdx]);

  const displayedFix = audit ? audit.aiFix || audit.result.defaultFix : '';

  const visibleFindings = useMemo(() => {
    if (!audit || filter === 'credits') return [];
    if (filter === 'all') return audit.result.list;
    return audit.result.list.filter((f) => f.cat === filter);
  }, [audit, filter]);

  const showCredits =
    audit && (filter === 'credits' || (filter === 'all' && audit.result.credits.length > 0));

  const judgedLean = audit ? (audit.result.score / 100) * 2 - 1 : 0;
  const receiptDate = useMemo(
    () =>
      audit
        ? new Date(audit.id > 1_000_000_000_000 ? audit.id : Date.now()).toLocaleDateString(
            'en-GB',
            {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            }
          )
        : '',
    [audit?.id]
  );

  return (
    <div
      ref={appRef}
      className="canvas-app"
      style={audit ? ({ '--lean': judgedLean } as React.CSSProperties) : undefined}
    >
      <div className="press-backdrop" aria-hidden="true">
        <RisoFieldCanvas />
        <div className="press-margin press-margin-left">
          <span className="press-vernier is-pink" />
        </div>
        <div className="press-margin press-margin-right">
          <span className="press-vernier is-blue" />
        </div>
        <svg className="press-reg is-tl" width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="5" stroke="currentColor" strokeWidth="1.2" />
          <path d="M10 1V19M1 10H19" stroke="currentColor" strokeWidth="1" />
        </svg>
        <svg className="press-reg is-tr" width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="5" stroke="currentColor" strokeWidth="1.2" />
          <path d="M10 1V19M1 10H19" stroke="currentColor" strokeWidth="1" />
        </svg>
        <svg className="press-reg is-bl" width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="5" stroke="currentColor" strokeWidth="1.2" />
          <path d="M10 1V19M1 10H19" stroke="currentColor" strokeWidth="1" />
        </svg>
        <svg className="press-reg is-br" width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="5" stroke="currentColor" strokeWidth="1.2" />
          <path d="M10 1V19M1 10H19" stroke="currentColor" strokeWidth="1" />
        </svg>
      </div>

      <header className="shell topbar">
        <a
          href="/"
          className="wordmark"
          onClick={(e) => {
            if (audit) {
              e.preventDefault();
              handleReset();
            }
          }}
        >
          <span className="wordmark-slop">Slop</span>
          <span className="wordmark-or">or</span>
          <span className="wordmark-not">Not</span>
        </a>

        {audit && (
          <button type="button" className="ghost-btn" onClick={handleReset}>
            New scan
          </button>
        )}
      </header>

      <section
        ref={stageRef}
        className={`stage ${audit ? 'is-judged' : ''} ${busy ? 'is-weighing' : ''}`}
        onPointerMove={handleStagePointerMove}
        onPointerLeave={handleStagePointerLeave}
        style={audit ? ({ '--lean': judgedLean } as React.CSSProperties) : undefined}
      >
        <div className="shell stage-inner">
          <h1 className="balance" aria-label="Slop or not?">
            <span className="beam" aria-hidden="true">
              <span className="word word-slop" data-text="Slop">
                Slop
              </span>
              <span className="word-or">or</span>
              <span className="word word-not" data-text="not?">
                not?
              </span>
            </span>
            <span className="fulcrum" aria-hidden="true" />
          </h1>

          {!audit && (
            <p className="stage-lead">
              Feed it a URL, a screenshot or a diff. It weighs the evidence and prints a verdict.
            </p>
          )}

          <div
            ref={cmdCardRef}
            className={`feeder ${busy ? 'is-busy' : ''} ${typedDomain ? 'has-target' : ''}`}
          >
            <div className="feeder-rail">
              <div className="press-tabs" role="tablist" aria-label="Input mode">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    role="tab"
                    type="button"
                    className="press-tab"
                    aria-selected={mode === m.id}
                    onClick={() => {
                      setMode(m.id);
                      setErrorMsg('');
                    }}
                  >
                    <span className="press-tab-pip" aria-hidden="true" />
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>

              <div className="rail-meta">
                {busy ? (
                  <div className="weighing-label" aria-live="polite">
                    <span className="reg-mark is-spinning" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.4" />
                        <path d="M8 1V15M1 8H15" stroke="currentColor" strokeWidth="1.2" />
                      </svg>
                    </span>
                    <span>{stepLabel}</span>
                  </div>
                ) : (
                  <div className="rail-idle">
                    <span className="reg-mark" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.4" />
                        <path d="M8 1V15M1 8H15" stroke="currentColor" strokeWidth="1.2" />
                      </svg>
                    </span>
                    <kbd className="kbd" title="Press / to focus">
                      /
                    </kbd>
                  </div>
                )}
              </div>
            </div>

            <div className="press-bed">
              <span className="crop-mark is-tl" aria-hidden="true" />
              <span className="crop-mark is-tr" aria-hidden="true" />
              <span className="crop-mark is-bl" aria-hidden="true" />
              <span className="crop-mark is-br" aria-hidden="true" />

              {busy && <div className="press-scan-ribbon" aria-hidden="true" />}

              {mode === 'url' && (
                <form
                  className="cmd-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy) runUrlAudit(urlInput);
                  }}
                  noValidate
                >
                  <label className="cmd-input-wrap">
                    <span className="sr-only">Website URL</span>
                    <span className="cmd-favicon" aria-hidden="true">
                      {typedDomain ? (
                        <img
                          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(
                            typedDomain
                          )}&sz=32`}
                          alt=""
                        />
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                          <circle cx="7" cy="7" r="5.2" stroke="currentColor" strokeWidth="1.3" />
                          <path
                            d="M2 7H12M7 1.8C8.6 3.5 8.6 10.5 7 12.2C5.4 10.5 5.4 3.5 7 1.8Z"
                            stroke="currentColor"
                            strokeWidth="1.2"
                          />
                        </svg>
                      )}
                    </span>
                    <input
                      ref={urlRef}
                      type="url"
                      inputMode="url"
                      autoComplete="url"
                      spellCheck={false}
                      className="cmd-input"
                      placeholder="domain.com"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="btn-primary" disabled={busy}>
                    <span className="btn-press-icon" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                        <path
                          d="M2 10.5H12M7 2.5V8.5M4.25 6L7 8.75L9.75 6"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    <span>{busy ? 'Weighing' : 'Weigh it'}</span>
                  </button>
                </form>
              )}

              {mode === 'shot' && (
                <>
                  <button
                    type="button"
                    className={`shot-drop ${isDrag ? 'is-drag' : ''}`}
                    disabled={busy}
                    onClick={() => fileRef.current?.click()}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      setIsDrag(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDrag(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsDrag(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDrag(false);
                      runFileAudit(e.dataTransfer.files[0]);
                    }}
                  >
                    <strong>Drop or paste a screenshot</strong>
                    <span>PNG, JPG or WebP</span>
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      runFileAudit(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </>
              )}

              {mode === 'code' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy) runCodeAudit(codeInput);
                  }}
                  noValidate
                >
                  <label htmlFor="codeEditor" className="sr-only">
                    Code or git diff
                  </label>
                  <textarea
                    id="codeEditor"
                    className="code-box"
                    spellCheck={false}
                    placeholder="Paste code, git diff, or any copy/text"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                  />
                  <div className="code-actions">
                    <div className="code-presets">
                      <button
                        type="button"
                        className="preset-pill"
                        onClick={() => {
                          setCodeInput(SAMPLE_SLOP_CODE);
                          runCodeAudit(SAMPLE_SLOP_CODE);
                        }}
                      >
                        Sample code
                      </button>
                      <button
                        type="button"
                        className="preset-pill"
                        onClick={() => {
                          setCodeInput(SAMPLE_SLOP_COPY);
                          runCodeAudit(SAMPLE_SLOP_COPY);
                        }}
                      >
                        Sample AI copy
                      </button>
                    </div>
                    <button type="submit" className="btn-primary is-sm" disabled={busy}>
                      Weigh it
                    </button>
                  </div>
                </form>
              )}

              {errorMsg && (
                <div className="err-banner" role="alert">
                  {errorMsg}
                </div>
              )}

              <div className="press-strip" aria-hidden="true">
                <div className="press-ruler" />
                <div className="press-strip-row">
                  <span className="press-spec">
                    {mode === 'url'
                      ? typedDomain
                        ? `Target ${typedDomain}`
                        : 'Feed live URL'
                      : mode === 'shot'
                        ? 'Feed viewport capture'
                        : 'Feed source or diff'}
                  </span>
                  <span className="riso-swatches">
                    <i className="sw-pink" />
                    <i className="sw-blue" />
                    <i className="sw-green" />
                    <i className="sw-ink" />
                  </span>
                </div>
              </div>
            </div>
          </div>

          {!audit && (
            <div className="samples" role="group" aria-label="Sample sites">
              <span className="samples-label">Proof tickets</span>
              {SAMPLE_DOMAINS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className="sample-btn"
                  disabled={busy}
                  onClick={() => {
                    setMode('url');
                    setUrlInput(d);
                    runUrlAudit(d);
                  }}
                >
                  <span className="ticket-hole" aria-hidden="true" />
                  <span>{d}</span>
                </button>
              ))}
            </div>
          )}

          {history.length > 1 && (
            <div className="history-bar" aria-label="Recent scans">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`hist-pill ${audit?.id === item.id ? 'is-current' : ''}`}
                  onClick={() => {
                    runWithTransition(() => {
                      setAudit(item);
                      setFilter('all');
                    });
                  }}
                >
                  <span>{clipText(item.name, 18)}</span>
                  <b className={`is-${item.result.status}`}>{item.result.score}%</b>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <main className="shell main-content">
        {audit && (
          <section className="verdict" ref={resultsRef} aria-label="Audit results">
            <div className="verdict-grid">
              <div className="receipt-slot">
                <article key={audit.id} className={`receipt is-${audit.result.status}`}>
                  <header className="receipt-head">
                    <span>SlopOrNot</span>
                    <span>No. {String(audit.id).slice(-5)}</span>
                  </header>
                  <p className="receipt-target">{audit.name}</p>
                  <p className="receipt-meta">
                    {MODE_NOUNS[audit.mode]} scan, {receiptDate}
                  </p>

                  <ul className="receipt-lines">
                    {audit.result.list.length === 0 && audit.result.credits.length === 0 && (
                      <li className="receipt-line">
                        <span>No patterns triggered</span>
                        <i aria-hidden="true" />
                        <b>0</b>
                      </li>
                    )}
                    {audit.result.list.map((f) => (
                      <li key={f.key} className="receipt-line">
                        <span>{f.label}</span>
                        <i aria-hidden="true" />
                        <b>+{f.pts}</b>
                      </li>
                    ))}
                    {audit.result.credits.map((c) => (
                      <li key={c.label} className="receipt-line is-credit">
                        <span>{c.label}</span>
                        <i aria-hidden="true" />
                        <b>-{c.pts}</b>
                      </li>
                    ))}
                  </ul>

                  <div className="receipt-sum">
                    <span>Points</span>
                    <b>{audit.result.pts}</b>
                  </div>
                  <div className="receipt-sum">
                    <span>Credits</span>
                    <b>-{audit.result.minus}</b>
                  </div>
                  <div className="receipt-total">
                    <span>Slop score</span>
                    <b>{displayScore}%</b>
                  </div>
                  <p className="receipt-formula">
                    {`round(100 \u00d7 (1 \u2212 e^(\u2212max(0, ${audit.result.pts} + 6 \u2212 ${audit.result.minus}) / 32)))`}
                  </p>
                  <p className="receipt-thanks">
                    {tone === 'serious'
                      ? 'Pattern evidence, not intent'
                      : 'Thank you for not prompting and praying'}
                  </p>

                  <div className={`stamp is-${audit.result.status}`} aria-hidden="true">
                    <span>{STAMP_WORDS[audit.result.status]}</span>
                  </div>
                </article>
              </div>

              <div className="verdict-side">
                <div className="verdict-head">
                  <p className={`status-tag is-${audit.result.status}`}>
                    <span className="status-swatch" aria-hidden="true" />
                    {STAMP_WORDS[audit.result.status]}, {audit.result.score}%
                  </p>

                  <div className="tone-seg" role="group" aria-label="Report tone">
                    <span
                      className="tone-glider"
                      aria-hidden="true"
                      style={{ transform: `translateX(${tone === 'serious' ? 100 : 0}%)` }}
                    />
                    <button
                      type="button"
                      className="tone-btn"
                      aria-pressed={tone === 'roast'}
                      onClick={() => setTone('roast')}
                    >
                      Roast
                    </button>
                    <button
                      type="button"
                      className="tone-btn"
                      aria-pressed={tone === 'serious'}
                      onClick={() => setTone('serious')}
                    >
                      Serious
                    </button>
                  </div>
                </div>

                <h2 ref={resultsHeadingRef} tabIndex={-1} className="verdict-line">
                  {displayedVerdict}
                </h2>

                <div className="verdict-actions">
                  <button type="button" className="btn-ink" onClick={handleExportPng}>
                    {exportDone ? 'Receipt saved' : 'Export receipt PNG'}
                  </button>
                  <button type="button" className="btn-line" onClick={handleCopyMarkdown}>
                    {copyDone ? 'Copied' : 'Copy Markdown'}
                  </button>
                  {tone === 'roast' && roastPool.length > 1 && (
                    <button
                      type="button"
                      className="btn-line"
                      onClick={() => setRoastIdx((i) => i + 1)}
                    >
                      Another roast
                    </button>
                  )}
                </div>

                {tone === 'roast' && audit.aiRoasts && audit.aiRoasts.length > 0 && (
                  <ul className="critic-notes" aria-label="Critic notes">
                    {audit.aiRoasts.map((item, idx) => (
                      <li key={idx}>
                        <strong>{item.line}</strong>
                        {item.evidence && <span>{item.evidence}</span>}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="evidence-view">
                  {audit.img ? (
                    <PixelSplitStage img={audit.img} domainName={audit.name} />
                  ) : audit.previewUrl ? (
                    <div className="viewport-stage">
                      <div className="viewport-toolbar">
                        <div className="toolbar-left">
                          <span className="toolbar-lens-icon" aria-hidden="true">
                            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                              <rect
                                x="1.5"
                                y="2.5"
                                width="11"
                                height="9"
                                rx="1.5"
                                stroke="currentColor"
                                strokeWidth="1.4"
                              />
                              <path
                                d="M7 2.5V11.5"
                                stroke="currentColor"
                                strokeWidth="1.4"
                                strokeDasharray="2 1.5"
                              />
                            </svg>
                          </span>
                          <span className="viewport-target">{audit.name}</span>
                        </div>
                        <span className="toolbar-meta">Homepage preview</span>
                      </div>
                      <div className="viewport-canvas-stage">
                        <img
                          src={audit.previewUrl}
                          alt={`Homepage preview of ${audit.name}`}
                          className="viewport-canvas"
                          loading="eager"
                          onError={(e) => {
                            const target = e.currentTarget;
                            if (!target.dataset.fb && audit.mode === 'url') {
                              target.dataset.fb = '1';
                              target.src = `https://image.thum.io/get/wait/2/width/1280/crop/860/noanimate/https://${audit.name}`;
                            }
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <dl className="evidence-stats">
                      <div>
                        <dt>{audit.codeMeta ? 'Language' : 'Source'}</dt>
                        <dd>
                          {audit.codeMeta ? audit.codeMeta.language : audit.source || 'n/a'}
                        </dd>
                      </div>
                      <div>
                        <dt>{audit.codeMeta ? 'Lines' : 'Words'}</dt>
                        <dd>{audit.codeMeta ? audit.codeMeta.linesCount : audit.words ?? 0}</dd>
                      </div>
                      <div>
                        <dt>Flags</dt>
                        <dd>{audit.result.list.length}</dd>
                      </div>
                      <div>
                        <dt>Credits</dt>
                        <dd>-{audit.result.minus}</dd>
                      </div>
                    </dl>
                  )}
                </div>

                <div className="weights" role="group" aria-label="Filter by category">
                  {audit.result.byCategory.map((cat, i) => {
                    const pct = cat.cap ? cat.pts / cat.cap : 0;
                    const selected = filter === cat.cat;
                    return (
                      <button
                        key={cat.cat}
                        type="button"
                        className={`weight-row ${selected ? 'is-selected' : ''}`}
                        aria-pressed={selected}
                        style={{ '--i': i } as React.CSSProperties}
                        onClick={() => handleFilterChange(filter === cat.cat ? 'all' : cat.cat)}
                      >
                        <span className="weight-label">{cat.label}</span>
                        <span className="weight-track" aria-hidden="true">
                          <i
                            className={pct >= 0.55 ? 'is-hot' : ''}
                            style={{ transform: `scaleX(${pct})` }}
                          />
                        </span>
                        <b className="weight-num">
                          {cat.pts}
                          <span>/{cat.cap}</span>
                        </b>
                      </button>
                    );
                  })}
                </div>

                <div className="fix-note">
                  <span className="fix-label">Fix this first</span>
                  <p>{displayedFix}</p>
                </div>
              </div>
            </div>

            <div className="ledger-sheet">
              <div className="ledger-bar">
                <h3 className="ledger-title">Evidence</h3>
                <div className="filter-bar" role="group" aria-label="Filter findings">
                  <button
                    type="button"
                    className="f-chip"
                    aria-pressed={filter === 'all'}
                    onClick={() => handleFilterChange('all')}
                  >
                    All {audit.result.list.length}
                  </button>
                  {audit.result.byCategory
                    .filter((c) => c.count > 0)
                    .map((c) => (
                      <button
                        key={c.cat}
                        type="button"
                        className="f-chip"
                        aria-pressed={filter === c.cat}
                        onClick={() => handleFilterChange(c.cat)}
                      >
                        {c.label} {c.count}
                      </button>
                    ))}
                  {audit.result.credits.length > 0 && (
                    <button
                      type="button"
                      className="f-chip"
                      aria-pressed={filter === 'credits'}
                      onClick={() => handleFilterChange('credits')}
                    >
                      Passed {audit.result.credits.length}
                    </button>
                  )}
                </div>
              </div>

              <ul key={`${audit.id}-${filter}`} className="ledger-grid">
                {visibleFindings.length === 0 && !showCredits && (
                  <li className="ledger-cell is-wide">
                    <div className="fc-head">
                      <span className="fc-cat">Clean</span>
                      <span className="fc-pts is-pass">0</span>
                    </div>
                    <h4>No patterns triggered</h4>
                  </li>
                )}

                {visibleFindings.map((f, idx) => {
                  const quotes = Array.from(new Set(f.quotes.map((q) => formatQuoteText(q, 140))));
                  return (
                    <li
                      key={f.key}
                      className="ledger-cell"
                      style={{ '--stagger': Math.min(idx, 6) } as React.CSSProperties}
                    >
                      <div className="fc-head">
                        <span className="fc-cat">{CATEGORY_LABELS[f.cat]}</span>
                        <span className="fc-pts">+{f.pts}</span>
                      </div>
                      <h4>{tone === 'serious' ? f.label : f.roast}</h4>
                      {quotes.length > 0 && (
                        <div className="fc-quotes">
                          {quotes.map((q) => (
                            <p key={q}>{q}</p>
                          ))}
                        </div>
                      )}
                      <p className="fc-why">{f.why}</p>
                    </li>
                  );
                })}

                {showCredits &&
                  audit.result.credits.map((c, idx) => (
                    <li
                      key={c.label}
                      className="ledger-cell is-credit"
                      style={
                        {
                          '--stagger': Math.min(idx + visibleFindings.length, 6),
                        } as React.CSSProperties
                      }
                    >
                      <div className="fc-head">
                        <span className="fc-cat">Credit</span>
                        <span className="fc-pts is-pass">-{c.pts}</span>
                      </div>
                      <h4>{c.label}</h4>
                      <p className="fc-why">{c.detail}</p>
                    </li>
                  ))}
              </ul>
            </div>
          </section>
        )}
      </main>

      <footer className="shell colophon">
        <p>Scores pattern evidence in markup, copy and pixels. Never intent.</p>
        <p className="colophon-credit">Developed by Tanvir Rafi</p>
      </footer>
    </div>
  );
}
