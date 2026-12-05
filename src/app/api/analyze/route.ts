import { NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { analyzeMarkup, extractBodyText, extractPageDigest, isChallengePage } from '@/lib/analyzer';
import type { AnalyzeApiResponse } from '@/lib/types';

function findLocalBrowser(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

function runBrowserCapture(bin: string, args: string[], timeoutMs = 12000): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (_err, stdout) => {
        resolve(typeof stdout === 'string' ? stdout : '');
      }
    );
  });
}

async function renderWithLocalBrowser(
  targetUrl: string
): Promise<{ html: string; screenshotDataUrl: string | null }> {
  const bin = findLocalBrowser();
  if (!bin) return { html: '', screenshotDataUrl: null };

  const baseArgs = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--window-size=1280,860',
  ];

  const shotPath = join(tmpdir(), `slopornot-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);

  const [rawStdout] = await Promise.all([
    runBrowserCapture(bin, [...baseArgs, '--dump-dom', targetUrl], 12000),
    runBrowserCapture(bin, [...baseArgs, `--screenshot=${shotPath}`, targetUrl], 12000),
  ]);

  const htmlStart = rawStdout.indexOf('<!DOCTYPE');
  const altStart = htmlStart >= 0 ? htmlStart : rawStdout.indexOf('<html');
  const html = altStart >= 0 ? rawStdout.slice(altStart, altStart + 2_500_000) : '';

  let screenshotDataUrl: string | null = null;
  if (existsSync(shotPath)) {
    try {
      const buf = await readFile(shotPath);
      if (buf.byteLength > 4000 && buf.byteLength < 6_000_000) {
        screenshotDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      }
    } catch {
      screenshotDataUrl = null;
    } finally {
      await unlink(shotPath).catch(() => {});
    }
  }

  return { html, screenshotDataUrl };
}

export const maxDuration = 45;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost') ||
    h === '::1' ||
    h.startsWith('fc') ||
    h.startsWith('fd') ||
    h.startsWith('fe80')
  ) {
    return true;
  }

  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

async function fetchTimedText(url: string, ms: number, maxBytes: number, headers: Record<string, string> = {}): Promise<string> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, ...headers },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    const slice = buf.byteLength > maxBytes ? buf.slice(0, maxBytes) : buf;
    return new TextDecoder().decode(slice);
  } finally {
    clearTimeout(id);
  }
}

async function fetchMicrolink(targetUrl: string): Promise<{ html: string; imgUrl: string | null }> {
  const base =
    'https://api.microlink.io/?url=' +
    encodeURIComponent(targetUrl) +
    '&screenshot=true&meta=false&viewport.width=1280&viewport.height=860';

  let json: { status?: string; data?: { html?: string; screenshot?: { url?: string } } } | null = null;
  let rateLimited = false;

  const ctrl1 = new AbortController();
  const id1 = setTimeout(() => ctrl1.abort(), 22000);
  try {
    const res1 = await fetch(`${base}&data.html.selector=html&data.html.attr=html`, {
      signal: ctrl1.signal,
      headers: { 'User-Agent': USER_AGENT },
    });
    if (res1.status === 429) {
      rateLimited = true;
    } else if (res1.ok) {
      const parsed = (await res1.json()) as {
        status?: string;
        data?: { html?: string; screenshot?: { url?: string } };
      };
      if (parsed?.status === 'success') json = parsed;
    }
  } catch {
    json = null;
  } finally {
    clearTimeout(id1);
  }

  if (!json && !rateLimited) {
    try {
      const raw = await fetchTimedText(base, 18000, 1_000_000);
      json = JSON.parse(raw);
    } catch {
      json = null;
    }
  }

  return {
    html: json?.data?.html || '',
    imgUrl: json?.data?.screenshot?.url || null,
  };
}

async function fetchImageAsDataUrl(imgUrl: string, timeoutMs = 10000, minBytes = 500): Promise<string | null> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(imgUrl, { signal: ctrl.signal, headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/png';
    if (!contentType.startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < minBytes || buf.byteLength > 6_000_000) return null;
    const b64 = Buffer.from(buf).toString('base64');
    return `data:${contentType};base64,${b64}`;
  } catch {
    return null;
  } finally {
    clearTimeout(id);
  }
}

async function fetchFallbackScreenshot(targetUrl: string): Promise<string | null> {
  const thumUrl = `https://image.thum.io/get/wait/3/width/1280/crop/860/noanimate/${targetUrl}`;
  const thum = await fetchImageAsDataUrl(thumUrl, 24000, 12_000);
  if (thum) return thum;

  const mshotsUrl = `https://s0.wp.com/mshots/v1/${encodeURIComponent(targetUrl)}?w=1280&h=860`;
  const first = await fetchImageAsDataUrl(mshotsUrl, 10000, 28_000);
  if (first) return first;

  await new Promise((r) => setTimeout(r, 3200));
  return fetchImageAsDataUrl(`${mshotsUrl}&_r=1`, 10000, 28_000);
}

async function fetchSpaBundle(html: string, baseUrl: string): Promise<string> {
  const $ = cheerio.load(html);
  const entryUrls = new Set<string>();

  const addScriptUrl = (raw: string) => {
    if (!raw || raw.startsWith('data:')) return;
    try {
      const resolved = new URL(raw, baseUrl);
      if (isPrivateHost(resolved.hostname)) return;
      if (!/\.m?js(\?|$)/i.test(resolved.pathname)) return;
      entryUrls.add(resolved.href);
    } catch {
      // ignore invalid URL
    }
  };

  $('script[type="module"][src]').each((_, el) => addScriptUrl($(el).attr('src') || ''));
  $('link[rel="modulepreload"][href]').each((_, el) => addScriptUrl($(el).attr('href') || ''));
  $('script[src]').each((_, el) => {
    const src = $(el).attr('src') || '';
    if (/index|main|app|page|home|chunk/i.test(src)) addScriptUrl(src);
  });

  if (entryUrls.size === 0) return '';

  const entryList = [...entryUrls].slice(0, 4);
  const entryTexts = await Promise.all(
    entryList.map((u) => fetchTimedText(u, 10000, 1_500_000).catch(() => ''))
  );

  // Follow up to 4 lazy-loaded local JS chunks referenced in the entry bundle (e.g. Vite Home/Landing chunks)
  const chunkUrls = new Set<string>();
  const chunkRe = /['"`]((?:\.{0,2}\/|\/)?(?:assets|_next\/static\/chunks)\/[a-zA-Z0-9._/-]+\.m?js)['"`]/g;
  for (let i = 0; i < entryTexts.length; i++) {
    const src = entryTexts[i];
    if (!src) continue;
    for (const m of src.matchAll(chunkRe)) {
      if (chunkUrls.size >= 4) break;
      try {
        const resolved = new URL(m[1], entryList[i]);
        if (!isPrivateHost(resolved.hostname) && !entryUrls.has(resolved.href)) {
          chunkUrls.add(resolved.href);
        }
      } catch {
        // ignore invalid chunk path
      }
    }
  }

  const chunkTexts = await Promise.all(
    [...chunkUrls].map((u) => fetchTimedText(u, 8000, 800_000).catch(() => ''))
  );

  return [...entryTexts, ...chunkTexts].filter(Boolean).join('\n').slice(0, 2_800_000);
}

async function fetchStyles(htmlSources: string[], baseUrl: string): Promise<string> {
  const inlineParts: string[] = [];
  const hrefSet = new Set<string>();

  for (const srcHtml of htmlSources) {
    if (!srcHtml) continue;
    const $ = cheerio.load(srcHtml);
    $('style').each((_, el) => {
      const txt = $(el).text();
      if (txt) inlineParts.push(txt);
    });
    $('link[rel~="stylesheet"]').each((_, el) => {
      if (hrefSet.size >= 6) return;
      try {
        const u = new URL($(el).attr('href') || '', baseUrl);
        if (!isPrivateHost(u.hostname)) hrefSet.add(u.href);
      } catch {
        // ignore invalid href
      }
    });
  }

  const external = await Promise.all(
    [...hrefSet].map((href) => fetchTimedText(href, 4000, 300_000).catch(() => ''))
  );
  return `${inlineParts.join('\n')}\n${external.join('\n')}`;
}

export async function POST(req: Request) {
  let rawInput = '';
  let clientHtml = '';
  let clientJinaHtml = '';
  let clientScreenshotUrl = '';
  try {
    const body = (await req.json()) as {
      url?: unknown;
      clientHtml?: unknown;
      clientJinaHtml?: unknown;
      clientScreenshotUrl?: unknown;
    };
    rawInput = typeof body?.url === 'string' ? body.url.trim() : '';
    if (typeof body?.clientHtml === 'string' && body.clientHtml.length <= 2_500_000) {
      clientHtml = body.clientHtml;
    }
    if (typeof body?.clientJinaHtml === 'string' && body.clientJinaHtml.length <= 2_500_000) {
      clientJinaHtml = body.clientJinaHtml;
    }
    if (typeof body?.clientScreenshotUrl === 'string' && /^https:\/\/[^ ]+/.test(body.clientScreenshotUrl)) {
      clientScreenshotUrl = body.clientScreenshotUrl;
    }
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  if (!rawInput) {
    return NextResponse.json({ error: 'Enter a website link to check.' }, { status: 400 });
  }

  let normalizedUrl: URL;
  try {
    const withProto = /^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`;
    normalizedUrl = new URL(withProto);
    if (!['http:', 'https:'].includes(normalizedUrl.protocol) || !normalizedUrl.hostname.includes('.')) {
      throw new Error('bad url');
    }
  } catch {
    return NextResponse.json(
      { error: 'That link looks incomplete. Try a full domain like example.com.' },
      { status: 400 }
    );
  }

  if (isPrivateHost(normalizedUrl.hostname)) {
    return NextResponse.json(
      { error: 'Localhost and private network addresses cannot be scanned.' },
      { status: 400 }
    );
  }

  const targetUrl = normalizedUrl.href;
  const host = normalizedUrl.hostname.replace(/^www\./, '');

  const hasClientRendered = clientHtml.length > 0 && !isChallengePage(clientHtml) && extractBodyText(clientHtml).length > 200;
  const hasClientJina = clientJinaHtml.length > 0 && !isChallengePage(clientJinaHtml);

  const [directRes, microlinkRes, jinaRes] = await Promise.allSettled([
    fetchTimedText(targetUrl, 10000, 2_000_000, { Accept: 'text/html,application/xhtml+xml' }),
    hasClientRendered && clientScreenshotUrl
      ? Promise.resolve({ html: clientHtml, imgUrl: clientScreenshotUrl })
      : fetchMicrolink(targetUrl),
    hasClientJina
      ? Promise.resolve(clientJinaHtml)
      : hasClientRendered
        ? Promise.resolve('')
        : fetchTimedText(`https://r.jina.ai/${targetUrl}`, 14000, 2_000_000, { 'X-Return-Format': 'html' }),
  ]);

  const directHtml = directRes.status === 'fulfilled' ? directRes.value : '';
  const serverMl = microlinkRes.status === 'fulfilled' ? microlinkRes.value : { html: '', imgUrl: null };
  const ml = {
    html: hasClientRendered ? clientHtml : serverMl.html,
    imgUrl: clientScreenshotUrl || serverMl.imgUrl,
  };
  const jinaHtml = jinaRes.status === 'fulfilled' ? jinaRes.value : '';

  const mlValid = ml.html && !isChallengePage(ml.html);
  const directValid = directHtml && !isChallengePage(directHtml);
  const jinaValid = jinaHtml && !isChallengePage(jinaHtml);

  const mlTextLen = mlValid ? extractBodyText(ml.html).length : 0;
  const jinaTextLen = jinaValid ? extractBodyText(jinaHtml).length : 0;
  const directTextLen = directValid ? extractBodyText(directHtml).length : 0;

  let html = '';
  let source: AnalyzeApiResponse['source'] = 'blocked';

  // Prefer JS-rendered DOM (Microlink, then Jina) before raw static directHtml
  if (mlValid && mlTextLen > 200) {
    html = ml.html;
    source = 'rendered';
  } else if (jinaValid && jinaTextLen > 200) {
    html = jinaHtml;
    source = 'rendered';
  } else if (directValid && directTextLen > 200) {
    html = directHtml;
    source = 'direct';
  } else if (jinaValid) {
    html = jinaHtml;
    source = 'static';
  } else if (directValid) {
    html = directHtml;
    source = 'direct';
  } else if (mlValid) {
    html = ml.html;
    source = 'rendered';
  }

  const anyChallenge =
    (ml.html && isChallengePage(ml.html)) ||
    (directHtml && isChallengePage(directHtml)) ||
    (jinaHtml && isChallengePage(jinaHtml));

  let localHtml = '';
  let localShot: string | null = null;
  if (extractBodyText(html).length < 200 || !ml.imgUrl) {
    const local = await renderWithLocalBrowser(targetUrl).catch(() => ({
      html: '',
      screenshotDataUrl: null,
    }));
    if (local.html && !isChallengePage(local.html) && extractBodyText(local.html).length > extractBodyText(html).length) {
      localHtml = local.html;
      html = local.html;
      source = 'rendered';
    }
    if (local.screenshotDataUrl) {
      localShot = local.screenshotDataUrl;
    }
  }

  let bundle = '';
  if (extractBodyText(html).length < 200 && (directValid || jinaValid || mlValid)) {
    try {
      bundle = await fetchSpaBundle(
        (directValid ? directHtml : '') || (jinaValid ? jinaHtml : '') || (mlValid ? ml.html : ''),
        targetUrl
      );
      if (bundle) source = 'js bundle';
    } catch {
      bundle = '';
    }
  }

  const [css, screenshotDataUrl] = await Promise.all([
    fetchStyles([directValid ? directHtml : '', html], targetUrl).catch(() => ''),
    (async () => {
      if (localShot) return localShot;
      if (ml.imgUrl) {
        const mlImg = await fetchImageAsDataUrl(ml.imgUrl);
        if (mlImg) return mlImg;
      }
      return fetchFallbackScreenshot(targetUrl);
    })(),
  ]);

  const combinedRaw = [directValid ? directHtml : '', jinaValid ? jinaHtml : '', mlValid ? ml.html : '', localHtml]
    .filter(Boolean)
    .join('\n');

  if (!bundle && extractBodyText(html).length < 200 && /<title[^>]*>[^<]*(404|not[ _]found)/i.test(combinedRaw)) {
    return NextResponse.json({ error: 'That link returned a 404 page. Even slop has to exist first.' }, { status: 422 });
  }

  if (!html && !screenshotDataUrl && !bundle) {
    return NextResponse.json(
      {
        error: anyChallenge
          ? 'This site is behind bot protection (like Cloudflare). Take a screenshot and drop it in Screenshot mode to audit it.'
          : 'This site blocked automated fetching. Upload a screenshot to inspect its visual patterns.',
      },
      { status: 422 }
    );
  }

  const { findings, credits, fromBundle, words } = analyzeMarkup({
    html,
    raw: combinedRaw,
    css,
    bundle,
  });

  const payload: AnalyzeApiResponse = {
    host,
    url: targetUrl,
    source,
    markupKb: Math.round((html.length + bundle.length) / 1024),
    findings,
    credits,
    fromBundle,
    words,
    screenshotDataUrl,
    pageDigest: extractPageDigest(html),
  };

  return NextResponse.json(payload);
}
