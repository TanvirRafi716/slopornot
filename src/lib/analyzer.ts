import * as cheerio from 'cheerio';
import type { Category, Credit, Finding, FindingQuote, PageDigest } from './types';
import { clipText } from './scoring';

const BUZZWORDS = [
  'unlock',
  'unleash',
  'elevate',
  'empower',
  'supercharge',
  'seamless',
  'effortless',
  'revolutioni',
  'game-chang',
  'cutting-edge',
  'state-of-the-art',
  'next-level',
  'leverage',
  'streamline',
  'robust',
  'innovative',
  'comprehensive',
  'tailored',
  'holistic',
  'synergy',
  'world-class',
  'best-in-class',
  'transform your',
  'take your',
  'boost your',
  'skyrocket',
  'harness',
  'unparalleled',
  'delve',
  'ever-evolving',
  'fast-paced',
  'in today’s',
  "in today's",
  'peace of mind',
  'top-notch',
  'exceptional',
  'look no further',
  'dive into',
  'empowering',
  'one-stop',
  'hassle-free',
  'stunning',
  'all-in-one',
  'next generation',
  'like never before',
  'at your fingertips',
  'reimagin',
];

const HERO_CLICHE = [
  /^(discover|unlock|elevate|transform|empower|supercharge|revolutioni[sz]e|reimagine|experience|unleash|welcome to|introducing|meet the future)\b/i,
  /\byour\s+[a-z]+,\s*our\s+[a-z]+/i,
  /\b(the future of|next[- ]generation|all[- ]in[- ]one|made (simple|easy|effortless)|at your fingertips|like never before|one platform|seamless(ly)?|effortless(ly)?|10x|ai[- ]powered|powered by ai)\b/i,
  /\b(find the perfect|we create solutions|solutions for your business|build your dream|to the next level|grow your business|everything you need|redefin(e|ing)|elevate your|your journey)\b/i,
];

const TEMPLATE_HEADINGS = [
  /^(our )?services$/,
  /^why choose\b/,
  /^what (our )?(clients|customers|users|people|students|members) (say|are saying)/,
  /^how it works$/,
  /^(our |key |powerful |amazing )?features$/,
  /^testimonials$/,
  /^ready to (get started|transform|take|start|join|elevate|boost|begin|experience)/,
  /^get in touch$/,
  /^(contact us|about us)$/,
  /^meet (our|the) (team|experts)/,
  /^(our )?mission$/,
  /^join (thousands|our community|the)/,
  /^trusted by/,
  /^(simple|transparent|simple, transparent|flexible) pricing/,
  /^we provide the best/,
  /^our (story|values|process|clients|partners|team|work)$/,
  /^(everything|all) you need/,
  /^(choose|pick|find) (the|your) (right |perfect )?plan/,
  /^start your .{0,30} today/,
  /^(join|subscribe to) our newsletter/,
  /^why us\??$/,
  /^stay (updated|in the loop)/,
  /^(get|let’s get|let's get) started/,
];

const STOCK_RE =
  /images\.unsplash\.com|plus\.unsplash\.com|source\.unsplash\.com|images\.pexels\.com|cdn\.pixabay\.com|placeholder\.svg|via\.placeholder\.com|placehold\.(co|it)|picsum\.photos|randomuser\.me|i\.pravatar\.cc|ui-avatars\.com|dummyimage\.com|loremflickr/;

const COMMON_FONT_LIST = [
  'inter',
  'inter var',
  'inter tight',
  'geist',
  'geist sans',
  'geist mono',
  'poppins',
  'roboto',
  'open sans',
  'montserrat',
  'lato',
  'plus jakarta sans',
  'dm sans',
  'manrope',
  'nunito',
  'raleway',
  'playfair display',
  'space grotesk',
  'outfit',
  'system-ui',
  'sans-serif',
  'serif',
  'monospace',
  'arial',
  'helvetica',
  'helvetica neue',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'apple color emoji',
  'segoe ui emoji',
  'segoe ui symbol',
  'noto color emoji',
  'noto sans',
  'times',
  'times new roman',
  'georgia',
  'menlo',
  'monaco',
  'consolas',
  'courier',
  'courier new',
  'sf mono',
  'sfmono-regular',
  'liberation mono',
  'cambria',
  'inherit',
  'initial',
  'emoji',
  'math',
  'fangsong',
  'cursive',
];

const COMMON_FONT_SET = new Set(COMMON_FONT_LIST);
const COMMON_SQUASHED = new Set(COMMON_FONT_LIST.map((f) => f.replace(/[\s_-]+/g, '')));

function escAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

export function bundleToHtml(js: string): string {
  const out: string[] = [];
  // Matches jsx("div",{...}), jsxs("h1",{...}), (0,O.jsx)(`h1`,{...}), e.jsxs('p',{...})
  const re = /jsxs?\)?\(\s*(["'`])([a-z][a-z0-9]*)\1\s*,\s*\{([^{}]{0,1200})\}/g;
  let m: RegExpExecArray | null;
  let count = 0;

  const extractProp = (props: string, propName: string): string => {
    const pRe = new RegExp(`\\b${propName}:\\s*\\[?\\s*(["'\`])((?:\\\\.|(?!\\1).){0,500})\\1`);
    const pm = props.match(pRe);
    if (!pm) return '';
    const quote = pm[1];
    const raw = pm[2];
    if (quote === '"') {
      try {
        return JSON.parse(`"${raw}"`);
      } catch {
        return raw;
      }
    }
    return raw.replace(/\\n/g, ' ').replace(/\\(['"`\\])/g, '$1');
  };

  while ((m = re.exec(js)) && count++ < 8000) {
    const tag = m[2];
    const props = m[3];
    const c = extractProp(props, 'className');
    const kid = extractProp(props, 'children');
    const src = extractProp(props, 'src');
    const placeholder = extractProp(props, 'placeholder');
    const ariaLabel = extractProp(props, 'aria-label');
    const attrs = [
      c ? ` class="${escAttr(c)}"` : '',
      src ? ` src="${escAttr(src)}"` : '',
      placeholder ? ` placeholder="${escAttr(placeholder)}"` : '',
      ariaLabel ? ` aria-label="${escAttr(ariaLabel)}"` : '',
    ].join('');
    out.push(`<${tag}${attrs}>${escAttr(kid)}</${tag}>`);
  }

  // Second pass: recover h1/h2/h3 whose children:[...] contain nested jsx() spans/brs
  const headRe = /jsxs?\)?\(\s*(["'`])(h[1-3])\1\s*,\s*\{children:\[([\s\S]{1,420}?)\]\}/g;
  let hm: RegExpExecArray | null;
  let hCount = 0;
  while ((hm = headRe.exec(js)) && hCount++ < 80) {
    const tag = hm[2];
    const inner = hm[3];
    const pieces: string[] = [];
    for (const sm of inner.matchAll(/(?:^|[,:\[]\s*)(["'`])((?:\\.|(?!\1).){1,120})\1/g)) {
      const val = sm[2].trim();
      if (val && !/^(?:span|br|em|strong|b|i|div|p|h[1-6]|h-[\w-]+)$/.test(val)) {
        pieces.push(val);
      }
    }
    if (pieces.length > 0) {
      out.push(`<${tag}>${escAttr(pieces.join(' '))}</${tag}>`);
    }
  }

  return `<body>${out.join('\n')}</body>`;
}

function cleanText(raw: string): string {
  return raw.replace(/\s+/g, ' ').replace(/\s([,.!?:;])/g, '$1').trim();
}

const SKIP_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'svg']);

function collectTextNodes(node: unknown, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  const n = node as { type?: string; name?: string; data?: string; children?: unknown[] };
  if (n.type === 'text') {
    if (n.data) out.push(n.data);
    return;
  }
  if (n.type === 'tag' && n.name && SKIP_TEXT_TAGS.has(n.name.toLowerCase())) {
    return;
  }
  if (Array.isArray(n.children)) {
    for (const child of n.children) {
      collectTextNodes(child, out);
    }
  }
}

function nodeText($: cheerio.CheerioAPI, target: cheerio.Cheerio<any> | any): string {
  if (!target) return '';
  const els = typeof target.toArray === 'function' ? target.toArray() : [target];
  const out: string[] = [];
  for (const el of els) {
    collectTextNodes(el, out);
  }
  return cleanText(out.join(' '));
}

export function extractBodyText(html: string): string {
  if (!html) return '';
  try {
    const $ = cheerio.load(html);
    $('script, style, noscript, template, iframe, #lovable-badge').remove();
    const root = $('body').length ? $('body') : $.root();
    return nodeText($, root);
  } catch {
    return '';
  }
}

export function isChallengePage(html: string): boolean {
  if (!html) return false;
  const visible = extractBodyText(html);
  if (visible.length >= 400) return false;
  return /just a moment|attention required|checking your browser|enable javascript and cookies|cf-browser-verification|ddos-guard|access denied|verify you are human/i.test(
    `${html.slice(0, 4000)} ${visible}`
  );
}

export function extractPageDigest(html: string): PageDigest | null {
  if (!html) return null;
  try {
    const $ = cheerio.load(html);
    const title = clipText(nodeText($, $('title').first()), 90);
    const description = clipText($('meta[name="description"]').attr('content') || '', 160);
    $('script, style, noscript, template, svg, iframe').remove();
    const headings: string[] = [];
    $('h1, h2, h3').each((_, el) => {
      if (headings.length >= 12) return;
      const t = clipText(nodeText($, el), 90);
      if (t) headings.push(t);
    });
    const excerpt = clipText(nodeText($, $('body').length ? $('body') : $.root()), 1400);
    return { title, description, headings, excerpt };
  } catch {
    return null;
  }
}

function sentenceWith(text: string, re: RegExp): string | null {
  const m = text.match(new RegExp(`[^.!?“”"]{0,90}${re.source}[^.!?“”"]{0,90}`, re.flags.replace('g', '')));
  return m ? clipText(m[0], 130) : null;
}

const note = (t: string): FindingQuote => ({ note: t });

export function analyzeMarkup({
  html = '',
  raw = '',
  css = '',
  bundle = '',
}: {
  html?: string;
  raw?: string;
  css?: string;
  bundle?: string;
}): {
  findings: Finding[];
  credits: Credit[];
  fromBundle: boolean;
  words: number;
} {
  const findings: Finding[] = [];
  const credits: Credit[] = [];

  const add = (
    cat: Category,
    key: string,
    label: string,
    pts: number,
    roast: string,
    why: string,
    quotes: Array<FindingQuote | null | undefined> = []
  ) => {
    findings.push({
      cat,
      key,
      label,
      pts: Math.round(pts),
      roast,
      why,
      quotes: quotes.filter((q): q is FindingQuote => Boolean(q)).slice(0, 3),
    });
  };

  const credit = (label: string, pts: number, detail: string) => {
    credits.push({ label, pts, detail });
  };

  const all = `${raw}\n${html}`.toLowerCase();

  // 1. Fingerprints: explicit builder signatures
  const metaAuthor =
    all.match(/<meta[^>]+name=["'](?:author|generator)["'][^>]+content=["']([^"']+)/)?.[1] || '';

  const fpMatch: Array<[RegExp, RegExp, string]> = [
    [
      /id=["']lovable-badge|edit with lovable|lovable generated project|lovable-tagger|data-lov-id|gpteng\.co|\/lovable-uploads\//,
      /lovable/,
      'Lovable',
    ],
    [/data-v0-t|built with v0/, /\bv0\b/, 'v0'],
    [/bolt-preview|made with bolt/, /\bbolt\b/, 'Bolt'],
    [/create\.xyz\/|same\.new\//, /create\.xyz|same/, 'an AI app builder'],
  ];
  const fp = fpMatch.find(([re, mre]) => re.test(all) || mre.test(metaAuthor.toLowerCase()));
  if (fp) {
    const marker = /edit with lovable/.test(all)
      ? 'An "Edit with Lovable" badge'
      : /lovable generated project/.test(all)
        ? 'meta description: "Lovable Generated Project"'
        : metaAuthor
          ? `meta author: "${metaAuthor}"`
          : `${fp[2]} markers in the source`;
    add(
      'fingerprint',
      'gen',
      'Builder signature',
      30,
      `We found the receipt. It says ${fp[2]}.`,
      'This is not a pattern guess. The site carries the builder’s own markers left in the shipped page.',
      [note(marker)]
    );
  }

  const titleMatch = (all.match(/<title[^>]*>([^<]*)/)?.[1] || '').trim();
  if (/^(vite \+ react( \+ ts)?|create next app|react app|my v0 project|lovable app|vite app|next\.js app)$/.test(titleMatch)) {
    add(
      'fingerprint',
      'title',
      'Default page title',
      14,
      'The browser tab still says the framework’s starter name.',
      'The page title is still the starter template default, so the site shipped before anyone finished the basics.',
      [note(`<title>${titleMatch}</title>`)]
    );
  }

  // Parse DOM (or fallback to JS bundle reconstruction for empty-shell SPAs)
  let $ = cheerio.load(html || '<body></body>');
  $('script, style, noscript, template, iframe').remove();
  let text = nodeText($, $('body').length ? $('body') : $.root());
  const fromBundle = text.length < 200 && bundle.length > 1000;
  if (fromBundle) {
    $ = cheerio.load(bundleToHtml(bundle));
    text = nodeText($, $('body').length ? $('body') : $.root());
  }

  const words = text ? text.split(' ').filter(Boolean).length : 0;
  const low = text.toLowerCase();
  const allEls = $('body *').toArray();
  const heads = $('h1, h2, h3')
    .toArray()
    .filter((el) => nodeText($, el).length > 1);
  const leaves = allEls
    .filter((el) => $(el).children().length === 0)
    .map((el) => nodeText($, el))
    .filter((t) => t.length > 20);

  const around = (re: RegExp, left = 70): string | null => {
    for (const t of leaves) {
      const m = t.match(re);
      if (m && m.index !== undefined) {
        let a = Math.max(0, m.index - left);
        let b = Math.min(t.length, m.index + m[0].length + 70);
        if (a) a = t.indexOf(' ', a) + 1 || a;
        if (b < t.length) {
          const lastSpace = t.lastIndexOf(' ', b);
          b = lastSpace > m.index ? lastSpace : b;
        }
        return (a ? '…' : '') + t.slice(a, b).trim() + (b < t.length ? '…' : '');
      }
    }
    if (!left) {
      const m = text.match(re);
      if (m && m.index !== undefined) {
        return clipText(text.slice(m.index).split(/[.!?]\s/)[0], 130);
      }
    }
    return sentenceWith(text, re);
  };

  const h1 = $('h1').first().length ? $('h1').first() : $('h2').first();
  const h1Text = h1.length ? clipText(nodeText($, h1), 110) : '';

  // 2. Copy patterns
  if (h1Text && HERO_CLICHE.some((re) => re.test(h1Text))) {
    add(
      'copy',
      'hero',
      'Stock hero headline',
      13,
      'Your headline could sell literally anything.',
      'Generators open with a vague promise because they do not know what you actually built. A strong headline names the thing and who it is for.',
      [h1Text]
    );
  }

  const buzz = BUZZWORDS.map((b) => [b, low.split(b).length - 1] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const buzzTotal = buzz.reduce((s, [, n]) => s + n, 0);
  const buzzDensity = words ? (buzzTotal / words) * 1000 : 0;

  if (buzzTotal >= 3 && buzzDensity >= 4) {
    const quotes = buzz.slice(0, 2).map(([b]) => around(new RegExp(b.replace(/[-]/g, '\\-'), 'i')));
    const topWord = buzz[0][0];
    const headline =
      buzz[0][1] > 1
        ? `"${topWord}" ${buzz[0][1]} times. A robot committee approved every one.`
        : `"${topWord}", "${buzz[1]?.[0] || topWord}". Copy written by a pitch deck.`;
    add(
      'copy',
      'buzz',
      'Marketing filler',
      Math.min(16, 4 + buzzDensity * 1.2),
      headline,
      `${buzzTotal} filler words in ${words} words of copy. Models reach for these when they have no specific fact to offer: swap each for a number, a step, or a concrete noun.`,
      quotes
    );
  } else if (words > 150 && buzzDensity < 1.5) {
    credit(
      'No filler words',
      6,
      buzzTotal
        ? `Only ${buzzTotal} filler word${buzzTotal > 1 ? 's' : ''} in ${words} words. Basically clean.`
        : `${words} words of copy and not one "seamless" or "unlock".`
    );
  }

  const tHeads = heads
    .slice(1)
    .map((el) => nodeText($, el))
    .filter((t) => t.length < 60 && TEMPLATE_HEADINGS.some((re) => re.test(t.toLowerCase().replace(/[?!.]+$/, ''))));
  if (tHeads.length >= 2) {
    add(
      'copy',
      'sections',
      'Template section names',
      Math.min(15, tHeads.length * 3.5),
      `"${tHeads[0]}", "${tHeads[1]}". The landing page template table of contents.`,
      'These are the default section headings of every landing page starter. They label the box instead of saying anything specific.',
      tHeads
    );
  }

  const stats: string[] = [];
  for (const el of allEls) {
    const $el = $(el);
    if ($el.children().length > 0 || $el.closest('select, option').length > 0) continue;
    const t = nodeText($, el);
    if (/^[$€£]?\d[\d,.]*\s?(k|m|b)?\s?(\+|%)$|^\d+\/7$|^\d+(k|m)\+?$/i.test(t)) {
      const nextText = nodeText($, $el.next().length ? $el.next() : $el.parent().next());
      stats.push(clipText(t + (nextText && nextText.length < 40 ? ' ' + nextText : ''), 40));
    }
  }
  const plusStats = stats.filter((s) => /\+/.test(s)).length;
  if (stats.length >= 3 && plusStats >= 2) {
    add(
      'copy',
      'stats',
      'Round-number brag row',
      Math.min(10, 5 + stats.length),
      `${stats.slice(0, 3).map((s) => s.split(' ')[0]).join(', ')}. Numbers with a plus sign, sourced from nowhere.`,
      'A row of round numbers ending in plus signs is the most generated block on the web. Real proof has units, dates, and a source.',
      [stats.slice(0, 4).join('   ')]
    );
  }

  const stars = (text.match(/★/g) || []).length + $('svg[class*="star"], [class*="lucide-star"]').length;
  if (stars >= 5) {
    const quote = allEls
      .map((el) => nodeText($, el))
      .find((t) => /^[“"]/.test(t) && t.length > 40 && t.length < 260);
    add(
      'copy',
      'testimonials',
      'Five-star testimonials',
      9,
      'Five stars from "Sarah M., Marketing Director". Sure.',
      'Star ratings over quotes from first-name job titles read like placeholder fiction because generators invent them on every run.',
      [quote ? clipText(quote, 120) : note(`${stars} star icons`)]
    );
  }

  const emojiIcons: string[] = [];
  try {
    for (const el of allEls) {
      const $el = $(el);
      if ($el.children().length > 1 || $el.closest('select, option').length > 0) continue;
      const tag = (el as { name?: string }).name?.toLowerCase() || '';
      if (!/^(h1|h2|h3|h4|li|p|span|div|strong)$/.test(tag)) continue;
      const t = nodeText($, el);
      if (t && t.length < 70) {
        const m = t.match(/^\s*(\p{Extended_Pictographic})/u);
        if (m && !/[\u00a9\u00ae\u2122\u2764]/.test(m[1]) && !/[\u{1F1E6}-\u{1F1FF}]/u.test(m[1])) {
          emojiIcons.push(m[1]);
        }
      }
    }
  } catch {
    // ignore regex errors
  }
  if (emojiIcons.length >= 3) {
    add(
      'copy',
      'emoji',
      'Emoji as icons',
      Math.min(10, 4 + emojiIcons.length),
      `${emojiIcons.length} emoji doing an icon’s job.`,
      'Emoji standing in for icons and bullets at the start of card titles and list items is a hallmark of one-shot generated pages.',
      [note([...new Set(emojiIcons)].slice(0, 8).join(' '))]
    );
  }

  const prose = allEls
    .filter((el) => $(el).children().length === 0 && nodeText($, el).length > 50)
    .map((el) => nodeText($, el))
    .join(' ');
  const dashes = (prose.match(/\u2014/g) || []).length;
  if (dashes >= 3 && (dashes / Math.max(words, 1)) * 1000 >= 5) {
    add(
      'copy',
      'dash',
      'Em-dash habit',
      Math.min(12, 4 + dashes),
      `${dashes} em dashes in short copy. The model left fingerprints.`,
      'Language models lean heavily on em dashes in marketing prose. Four or more in short copy is one of the strongest copy tells.',
      [around(/\u2014/)]
    );
  }

  const notJust = around(/\b(?:not just|isn['’]t just|more than just)\b/i);
  if (notJust) {
    add(
      'copy',
      'notjust',
      '"Not just X" line',
      6,
      '"It’s not just a tool, it’s a movement." It is a tool.',
      '"Not just X, it’s Y" is one of the most common AI sentence templates.',
      [notJust]
    );
  }

  const threeBeat = text.match(/\b[A-Z][a-z]{2,9}\. [A-Z][a-z]{2,9}\. [A-Z][a-z]{2,9}\./);
  if (threeBeat) {
    add(
      'copy',
      'beat',
      'Three-beat slogan',
      7,
      `"${threeBeat[0].toLowerCase()}" — a haiku written by a landing page.`,
      'Three one-word sentences in a row is a slogan formula, not an editorial voice.',
      [threeBeat[0]]
    );
  }

  const navLinks = $('nav a, header a, nav button, header button')
    .toArray()
    .map((el) => nodeText($, el).toLowerCase());
  if (
    navLinks.includes('home') &&
    navLinks.filter((t) => /^(about|about us|services|contact|contact us|testimonials)$/.test(t)).length >= 2
  ) {
    add(
      'copy',
      'nav',
      'Template navigation',
      6,
      'Home, About Us, Services, Contact Us. A nav from 2009 generated in 2026.',
      'A "Home" link alongside About, Services, and Contact is an unedited template navbar. The logo already goes home.',
      [note(navLinks.filter((t) => t.length < 20).slice(0, 6).join('   '))]
    );
  }

  const btns = $('a, button')
    .toArray()
    .map((el) => nodeText($, el).toLowerCase());
  if (btns.some((t) => /^get started/.test(t)) && btns.some((t) => /^learn more/.test(t))) {
    add(
      'copy',
      'ctas',
      'Default CTA pair',
      5,
      '"Get Started" and "Learn More." The two default buttons.',
      'Generic calls to action hide what actually happens on click. Name the real next step.',
      [note('Get Started   Learn More')]
    );
  }

  // 3. Layout and code patterns
  const clsOf = (el: (typeof allEls)[number]) => $(el).attr('class') || '';
  const styleOf = (el: (typeof allEls)[number]) => $(el).attr('style') || '';

  const boldHeads = heads.filter(
    (el) => /\bfont-(bold|extrabold|black)\b/.test(clsOf(el)) || /font-weight:\s*(7|8|9)00/.test(styleOf(el))
  );
  const classedHeads = heads.filter((el) => clsOf(el).length > 0);
  if (h1.length && boldHeads.includes(h1[0]) && classedHeads.length > 0 && boldHeads.length / classedHeads.length > 0.5) {
    const h1Classes = clipText(
      clsOf(h1[0])
        .split(' ')
        .filter((c) => /font-|text-\d|text-\[/.test(c))
        .join(' '),
      60
    );
    add(
      'layout',
      'bold',
      'Bold everything',
      8,
      'Every headline is shouting. font-bold is not a hierarchy.',
      'Generators default to heavy 700–900 headings everywhere. Intentional typography lets scale and whitespace carry weight.',
      [note(`<h1 class="${h1Classes}">`), note(`${boldHeads.length} of ${classedHeads.length} headings are bold`)]
    );
  }
  if (h1.length && (/\bfont-(thin|extralight|light|normal)\b/.test(clsOf(h1[0])) || /font-weight:\s*(3|4)00/.test(styleOf(h1[0])))) {
    credit('Light display type', 4, 'Your headline is set light or regular rather than default bold.');
  }

  const gtext = allEls.filter(
    (el) => /bg-clip-text|background-clip:\s*text/.test(clsOf(el) + ' ' + styleOf(el)) && nodeText($, el).length > 0
  );
  if (gtext.length > 0) {
    add(
      'layout',
      'gtext',
      'Gradient text',
      Math.min(14, 9 + gtext.length * 1.5),
      'Gradient text. Your headline is wearing tie-dye to a job interview.',
      'Gradient-filled headings have been the signature move of AI landing pages since 2023.',
      gtext.slice(0, 2).map((el) => clipText(nodeText($, el), 60))
    );
  }

  const orbs = allEls.filter((el) => {
    const c = clsOf(el);
    return (
      /\bblur-(2xl|3xl|\[\d{2,}px\])/.test(c) &&
      /\b(absolute|fixed)\b/.test(c) &&
      /\brounded-full\b/.test(c) &&
      /\b(bg|from)-[a-z]+-\d00/.test(c)
    );
  });
  if (orbs.length >= 1) {
    add(
      'layout',
      'orbs',
      'Glowing orbs',
      Math.min(12, 6 + orbs.length * 2),
      'There is a glowing orb behind your hero and it has no job.',
      'Blurred color blobs floating behind content are filler decoration shipped by almost every AI template.',
      [note(`${orbs.length} blurred blob${orbs.length > 1 ? 's' : ''}: <div class="${clipText(clsOf(orbs[0]), 70)}">`)]
    );
  }

  if (h1.length && !fromBundle) {
    let badge: string | null = null;
    let node = h1;
    for (let up = 0; up < 3 && node.length && !badge; up++) {
      let sib = node.prev();
      for (let k = 0; k < 2 && sib.length && !badge; k++) {
        const pill = /\brounded-full\b/.test(sib.attr('class') || '')
          ? sib
          : sib.find('[class*="rounded-full"]').first();
        const t = pill.length ? nodeText($, pill) : '';
        if (pill.length && t.length > 2 && t.length < 60) {
          badge = t;
        }
        sib = sib.prev();
      }
      node = node.parent();
    }
    if (badge) {
      add(
        'layout',
        'badge',
        'Announcement pill',
        8,
        'A little pill above the headline announcing something. Groundbreaking.',
        'A rounded badge above the hero headline ("New", "Introducing", "AI-Powered") opens nearly every generated page.',
        [badge]
      );
    }
  }

  let gridQuote: string | null = null;
  let grids = 0;
  for (const g of allEls) {
    const $g = $(g);
    const c = clsOf(g);
    if (!/\bgrid-cols-(3|4)\b|:grid-cols-(3|4)\b/.test(c)) continue;
    const kids = $g.children().toArray();
    if (kids.length < 3 || kids.length > 12) continue;
    const iconCards = kids.filter((k) => {
      const $k = $(k);
      const kt = nodeText($, k);
      const hasIcon = $k.find('svg').length > 0 || /^\s*\p{Extended_Pictographic}/u.test(kt);
      return hasIcon && $k.find('h3, h4, h5').length > 0 && $k.find('p').length > 0;
    });
    const hasPricing = iconCards.some((k) => /[$\u20ac\u00a3\u20b9]\s?\d|\/\s?mo\b|per month/i.test(nodeText($, k)));
    if (iconCards.length >= 3 && !hasPricing) {
      grids++;
      if (!gridQuote) {
        gridQuote = iconCards
          .slice(0, 4)
          .map((k) => nodeText($, $(k).find('h3, h4, h5').first()))
          .join(', ');
      }
    }
  }
  if (grids > 0) {
    add(
      'layout',
      'cards',
      'Icon card grids',
      Math.min(14, 6 + grids * 3),
      'Icon, title, one sentence, times three. The holy trinity.',
      'Uniform icon-plus-title-plus-blurb cards in an even grid is how a generator pads a features section with no product imagery.',
      [note(`${grids} grid${grids > 1 ? 's' : ''} of icon cards: ${clipText(gridQuote || '', 80)}`)]
    );
  }

  const imgs = $('img[src], img[srcset], [style*="background"]')
    .toArray()
    .map((el) => {
      const $el = $(el);
      return `${$el.attr('src') || ''} ${$el.attr('srcset') || ''} ${$el.attr('style') || ''}`;
    });
  const stockCount =
    imgs.filter((s) => STOCK_RE.test(s)).length + (fromBundle ? (bundle.match(new RegExp(STOCK_RE.source, 'g')) || []).length : 0);
  if (stockCount > 0) {
    const matches = [...imgs, bundle].join(' ').match(new RegExp(STOCK_RE.source, 'g')) || [];
    const kinds = [...new Set(matches)].map((d) =>
      /unsplash/.test(d) ? 'Unsplash' : /pexels/.test(d) ? 'Pexels' : /pravatar|randomuser|ui-avatars/.test(d) ? 'fake avatars' : 'placeholders'
    );
    add(
      'layout',
      'stock',
      'Stock photos',
      Math.min(18, 9 + stockCount * 1.5),
      `${stockCount} stock photo${stockCount > 1 ? 's' : ''}. Placeholder imagery carrying the page.`,
      'Unsplash photos, placeholder SVGs, and synthetic avatars are what a generator inserts when it has no real product images.',
      [note(`${stockCount} images from ${[...new Set(kinds)].join(', ')}`)]
    );
  } else {
    const ownImages = imgs.filter(
      (s) => /\.(jpe?g|png|webp|avif)|_next\/image|framerusercontent|imgix|cloudinary/.test(s) && !/icon|logo|avatar|favicon/.test(s)
    ).length;
    if (ownImages >= 2) {
      credit('Real imagery', 4, `${ownImages} custom images and not a single stock photo.`);
    }
  }

  const palette = $('a, button')
    .toArray()
    .map((el) => clsOf(el))
    .map((c) => c.match(/\b(?:bg|from)-(blue|indigo|purple|violet|green|emerald|teal|cyan|sky|orange|amber|pink|rose|red|lime|fuchsia|yellow)-(400|500|600|700)\b/)?.[0])
    .filter((v): v is string => Boolean(v));
  if (palette.length >= 2) {
    add(
      'layout',
      'palette',
      'Stock Tailwind colours',
      Math.min(9, 4 + palette.length),
      `${palette[0]} on the buttons. The brand colour was never chosen.`,
      'Buttons in Tailwind’s default 500/600 swatches usually mean the color came from the prompt, not a deliberate palette.',
      [note([...new Set(palette)].slice(0, 3).join('   '))]
    );
  }

  const lucide = $('svg[class*="lucide"]');
  if (lucide.length >= 12) {
    const names = [
      ...new Set(
        lucide
          .toArray()
          .map((el) => (clsOf(el).match(/lucide-([a-z0-9-]+)/) || [])[1])
          .filter((v): v is string => Boolean(v))
      ),
    ].slice(0, 5);
    add(
      'layout',
      'lucide',
      'Lucide icon on every noun',
      Math.min(7, 3 + lucide.length / 8),
      `${lucide.length} Lucide icons. We can read without picture clues.`,
      'Lucide is the default icon set of shadcn and every AI builder. Putting one beside every label adds visual noise.',
      [note(names.join(', '))]
    );
  }

  const shadcnTokens = [
    '222.2 84% 4.9%',
    '222.2 47.4% 11.2%',
    '215.4 16.3% 46.9%',
    '214.3 31.8% 91.4%',
    'oklch(0.145 0 0)',
    'oklch(0.205 0 0)',
    'oklch(0.556 0 0)',
    'oklch(0.922 0 0)',
  ];
  const combinedCss = css + '\n' + raw;
  const shadcnHits = shadcnTokens.filter((v) => combinedCss.includes(v));
  if (shadcnHits.length >= 2) {
    add(
      'layout',
      'shadcn',
      'Untouched shadcn theme',
      11,
      'shadcn defaults, untouched. A rental car with plastic still on the seats.',
      'The CSS variables match shadcn’s starter tokens to the decimal: components were installed and never customized.',
      [note(`Default tokens: ${shadcnHits.slice(0, 3).join('   ')}`)]
    );
  }

  // Fonts check
  const families = new Set<string>();
  for (const m of combinedCss.matchAll(/font-family\s*:\s*([^;}{]+)/gi)) {
    m[1].split(',').forEach((f) => {
      const cleaned = f.replace(/["'()!]|important/g, '').trim().toLowerCase();
      if (cleaned) families.add(cleaned);
    });
  }
  for (const m of raw.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&]+)/gi)) {
    try {
      decodeURIComponent(m[1])
        .split('|')
        .forEach((f) => {
          const cleaned = f.split(':')[0].replace(/\+/g, ' ').trim().toLowerCase();
          if (cleaned) families.add(cleaned);
        });
    } catch {
      // ignore malformed URL
    }
  }

  const realFonts = [...families].filter(
    (f) => f && f.length < 40 && !f.startsWith('var(') && !f.startsWith('__') && !/fallback|icon|awesome|symbols|katex|mathjax/.test(f)
  );
  const squash = (f: string) => f.replace(/[\s_-]+/g, '');
  const customFonts = [
    ...new Set(
      realFonts.filter(
        (f) => !COMMON_FONT_SET.has(f) && !COMMON_SQUASHED.has(squash(f)) && !/^(geist|inter)/.test(squash(f))
      )
    ),
  ];

  if (customFonts.length > 0) {
    const formatted = customFonts
      .slice(0, 2)
      .map((f) => f.replace(/\b\w/g, (c) => c.toUpperCase()))
      .join(', ');
    credit('Chosen typeface', 6, `Custom type: ${formatted}. Someone actually picked a font.`);
  } else {
    const defaultFont = realFonts.find((f) =>
      /^(inter|poppins|montserrat|plus jakarta sans|dm sans|roboto|open sans|playfair display)$/.test(f)
    );
    if (defaultFont) {
      add(
        'layout',
        'font',
        'Default font',
        4,
        `${defaultFont}. A fine font — along with 400,000 other sites.`,
        'Not proof on its own, but generators default to the same five typefaces.',
        [note(`font-family: ${defaultFont}`)]
      );
    }
  }

  // 4. Nitpicks
  const nit = (
    key: string,
    label: string,
    pts: number,
    roast: string,
    why: string,
    quotes: Array<FindingQuote | null | undefined> = []
  ) => {
    if (!findings.some((f) => f.key === key)) {
      add('nitpick', key, label, pts, roast, why, quotes);
    }
  };

  if (/\/_next\//.test(all)) {
    nit(
      'next',
      'Next.js defaults',
      3,
      'Next.js, likely on Vercel. You and every developer alive.',
      'Not a crime, just the most common stack on the internet right now.',
      [note(/_vercel\/insights|vercel/.test(all) ? '/_next/ assets and Vercel insights' : '/_next/ assets')]
    );
  }
  if ([...families].some((f) => /^geist/.test(f.replace(/\s/g, '')))) {
    nit(
      'geist',
      'Geist typeface',
      3,
      'Geist. Vercel’s font on Vercel’s framework.',
      'Geist ships as the create-next-app default, so it reads as unchosen when left as-is.',
      [note('font-family: Geist')]
    );
  }
  const toggle = $('button, [role="switch"]')
    .toArray()
    .find((el) =>
      /theme|dark|light mode/i.test(`${$(el).attr('aria-label') || ''} ${$(el).attr('title') || ''} ${nodeText($, el)}`)
    );
  if (toggle) {
    nit(
      'toggle',
      'Theme toggle',
      3,
      'A dark mode toggle. The developer portfolio secret handshake.',
      'Every developer site ships one, and almost nobody presses it twice.',
      [note(`<button aria-label="${clipText($(toggle).attr('aria-label') || nodeText($, toggle) || 'toggle theme', 40)}">`)]
    );
  }
  if (/\bcontributions?\b/i.test(text)) {
    const match = (text.match(/\b[\d,]+\s+contributions?\b[^.]{0,24}/i) || ['GitHub contribution graph'])[0].replace(
      /\s+Less\s+More.*$/,
      ''
    );
    nit(
      'contrib',
      'Contribution graph',
      4,
      'A GitHub contribution graph. We get it, you commit.',
      'A wall of little green squares is the portfolio equivalent of a brag stat row.',
      [note(match)]
    );
  }
  const stackHead =
    heads.map((el) => nodeText($, el)).find((t) => /^(tech(nology)? stack|my stack|stack|tools i use|technologies|skills|tools & technologies)$/i.test(t)) ||
    allEls.map((el) => nodeText($, el)).find((t) => /^tech stack$/i.test(t));
  if (stackHead) {
    nit(
      'stack',
      'Tech stack wall',
      4,
      'A tech stack logo wall. The developer trophy cabinet.',
      'A grid of framework logos tells visitors what you installed, not what you built.',
      [stackHead]
    );
  }
  const bio = around(
    /\b(obsess(ing|ed)? over (the )?(small |little )?details|pixel[- ]perfect|passionate about|i love building|crafting (beautiful|delightful|digital)|turning ideas into|tinkerer|i build (things|products|stuff) for the web)\b/i,
    0
  );
  if (bio) {
    nit(
      'bio',
      'Portfolio bio cliché',
      4,
      '"Obsessing over small details." Said every portfolio, ever.',
      'A stock bio line shared across thousands of developer sites. Name one real thing you shipped instead.',
      [bio]
    );
  }
  const aiPow = around(/\bai[- ]powered\b/i);
  if (aiPow && !findings.some((f) => f.key === 'hero')) {
    nit(
      'aipow',
      '"AI-powered"',
      3,
      '"AI-powered." Sir, this is a website.',
      'When every landing page says AI-powered, the phrase carries zero signal.',
      [aiPow]
    );
  }
  const promptInput = $('textarea[placeholder], input[placeholder]')
    .toArray()
    .map((el) => $(el).attr('placeholder') || '')
    .find((t) => /describe|what do you want|what are you|ask (me )?anything|build|prompt|imagine|idea/i.test(t));
  if (promptInput) {
    nit(
      'prompt',
      'Prompt box hero',
      4,
      'A prompt box hero. The AI startup "Hello World".',
      'A giant text area asking what you want to build opens almost every AI product launched since 2024.',
      [promptInput]
    );
  }
  const centeredCols = allEls.filter((el) => /\bmx-auto\b/.test(clsOf(el)) && /\bmax-w-(xl|2xl|3xl|prose)\b/.test(clsOf(el)));
  if (centeredCols.length >= 2) {
    const colClass = clsOf(centeredCols[0]).match(/max-w-\S+/)?.[0] || 'max-w-2xl';
    nit(
      'column',
      'One centered column',
      3,
      `One centered ${colClass} column. The portfolio uniform.`,
      'A single narrow centered column is safe and readable, and identical to the last ten templates.',
      [note(`${centeredCols.length} × mx-auto ${colClass}`)]
    );
  }
  const rounds = allEls.filter((el) => /\brounded-(xl|2xl|3xl)\b/.test(clsOf(el))).length;
  if (rounds >= 8 && !findings.some((f) => f.key === 'cards')) {
    nit(
      'round',
      'Soft corners',
      3,
      `rounded-2xl, ${rounds} times. The corners have never been softer.`,
      'Large corner radii on every container is Tailwind’s house default. Vary radii by hierarchy.',
      [note(`${rounds} elements with rounded-xl or larger`)]
    );
  }
  const glass = allEls.filter((el) => /\bbackdrop-blur/.test(clsOf(el))).length;
  if (glass >= 2) {
    nit(
      'glass',
      'Frosted glass',
      3,
      'Frosted glass blur. Tasteful in moderation, suspicious in bulk.',
      'Backdrop blur is one of the most copied CSS effects of the last five years.',
      [note(`${glass} backdrop-blur elements`)]
    );
  }
  const fades = allEls.filter((el) => /opacity:\s*0[;\s]/.test(styleOf(el)) && /transform|translate/.test(styleOf(el))).length;
  if (fades >= 3) {
    nit(
      'fade',
      'Fade-in on load',
      3,
      'Everything fades up on load. The page does a little curtsy.',
      'Staggered fade-and-slide entrances on every block are the default motion of generated pages.',
      [note(`${fades} elements start hidden and slide in`)]
    );
  }
  const lucideCount = lucide.length;
  if (lucideCount >= 3 && lucideCount < 12) {
    nit(
      'lucidelite',
      'Lucide icons',
      2,
      `${lucideCount} Lucide icons. The shadcn starter pack is showing.`,
      'Lucide is the default icon pack of every Next.js starter.',
      [note(`${lucideCount} Lucide icons`)]
    );
  }
  if ($('[data-slot]').length > 0 && !findings.some((f) => f.key === 'shadcn')) {
    nit(
      'shadcnlite',
      'shadcn, seasoned',
      3,
      'shadcn components, lightly seasoned.',
      'Restyled, which helps — though the data-slot attributes still show underneath.',
      [note('data-slot attributes')]
    );
  }
  const dashAll = (text.match(/\u2014/g) || []).length;
  if (dashAll > 0 && !findings.some((f) => f.key === 'dash')) {
    nit(
      'dashlite',
      'Em dash',
      2,
      dashAll > 1 ? `${dashAll} em dashes. We noticed.` : 'One em dash. We noticed.',
      'Likely human, though the em dash remains a model favorite.',
      [around(/\S+\s?\u2014\s?\S+/)]
    );
  }
  let oneEmoji: string[] = [];
  try {
    oneEmoji = (text.match(/\p{Extended_Pictographic}/gu) || []).filter((e) => !/[©®™❤]/.test(e));
  } catch {
    // ignore
  }
  if (oneEmoji.length > 0 && !findings.some((f) => f.key === 'emoji')) {
    nit(
      'emojilite',
      'Stray emoji',
      2,
      `One ${oneEmoji[0]}. The friendly seal of approval.`,
      'A single stray emoji in a heading is harmless, and also what models add to sound approachable.',
      [around(/.{0,40}\p{Extended_Pictographic}/u)]
    );
  }

  return { findings, credits, fromBundle, words };
}
