import type {
  AiRoastItem,
  Category,
  CategoryBreakdown,
  Credit,
  Finding,
  FindingQuote,
  ScoredResult,
  SlopVerdictStatus,
} from './types';

export const CAPS: Record<Category, number> = {
  fingerprint: 34,
  copy: 40,
  layout: 36,
  visual: 18,
  nitpick: 18,
};

export const CATEGORY_LABELS: Record<Category, string> = {
  fingerprint: 'Signature',
  copy: 'Copy',
  layout: 'Layout & code',
  visual: 'Visual',
  nitpick: 'Nitpicks',
};

export const CATEGORY_ORDER: Category[] = ['fingerprint', 'copy', 'layout', 'visual', 'nitpick'];

const VERDICT_BANKS: Record<'clean' | 'human' | 'mild' | 'showing' | 'residue' | 'cousins' | 'prayed', string[]> = {
  clean: [
    'Okay, you actually have taste',
    'Zero prompt smell detected',
    'Built by someone who reads their own output',
    'Refreshingly allergic to templates',
  ],
  human: [
    'A human was here, we can tell',
    'Mostly hand-rolled, barely any autopilot',
    'Actual decisions were made here',
    'Feels written, not generated',
  ],
  mild: [
    'Mostly human, mildly suspicious',
    'Some autocomplete slipped past review',
    'A few defaults left on the table',
    'Close to original, still wearing stock shoes',
  ],
  showing: [
    'The AI is starting to show',
    'Half craft, half tab-complete',
    'You accepted a few too many suggestions',
    'Template gravity is pulling hard',
  ],
  residue: [
    'Prompt residue detected',
    'Smells strongly of one-shot generation',
    'The default settings are doing the driving',
    'Fresh off the prompt assembly line',
  ],
  cousins: [
    'This has 200 identical cousins online',
    'Certified starter-kit energy',
    'Copy-pasted from the great boilerplate in the sky',
    'Even the defaults look tired of being reused',
  ],
  prayed: [
    'Bro just prompted and prayed',
    'Shipped straight from the chat window',
    'Zero edits between generation and deploy',
    'Maximum prompt, minimum supervision',
  ],
};

const MODE_VERDICT_EXTRAS: Record<'url' | 'shot' | 'code', Record<'low' | 'mid' | 'high', string[]>> = {
  url: {
    low: ['Someone actually designed this site', 'No purple gradient in sight'],
    mid: ['A landing page that knows every SaaS trope', 'Looks like a template with a new logo'],
    high: ['This site has 200 cousins on Vercel', 'Built in one prompt and deployed before lunch'],
  },
  shot: {
    low: ['Pixels look intentional, not auto-graded', 'Clean palette, zero neon panic'],
    mid: ['The colour palette is hinting at a starter theme', 'Suspiciously familiar gradient lighting'],
    high: ['Your screenshot is glowing in default indigo', 'Every pixel screams AI landing page'],
  },
  code: {
    low: ['Clean diff, no apology comments found', 'Reads like someone who runs their own code'],
    mid: ['Half engineered, half copilot autocomplete', 'A few placeholder habits snuck into the diff'],
    high: ['Shipped straight from chat with TODOs intact', 'More apology comments than actual logic'],
  },
};

export function getRoastPool(
  score: number,
  mode: 'url' | 'shot' | 'code' = 'url'
): string[] {
  const band =
    score <= 12
      ? 'clean'
      : score <= 25
        ? 'human'
        : score <= 40
          ? 'mild'
          : score <= 55
            ? 'showing'
            : score <= 70
              ? 'residue'
              : score <= 85
                ? 'cousins'
                : 'prayed';
  const tier = score <= 32 ? 'low' : score <= 59 ? 'mid' : 'high';
  return [...MODE_VERDICT_EXTRAS[mode][tier], ...VERDICT_BANKS[band]];
}

const VERDICTS: Array<[number, string]> = [
  [12, VERDICT_BANKS.clean[0]],
  [25, VERDICT_BANKS.human[0]],
  [40, VERDICT_BANKS.mild[0]],
  [55, VERDICT_BANKS.showing[0]],
  [70, VERDICT_BANKS.residue[0]],
  [85, VERDICT_BANKS.cousins[0]],
  [101, VERDICT_BANKS.prayed[0]],
];

const FIX_ADVICE: Record<string, string> = {
  gen: 'Strip the AI builder badge, generator meta tags, and asset paths before shipping.',
  title: 'Replace the starter framework <title> with the actual name and purpose of the page.',
  hero: 'Rewrite the main headline to name what the product does and who uses it, without hype verbs.',
  buzz: 'Cut generic filler words like seamless, unlock, and elevate; replace each with a concrete fact or number.',
  sections: 'Rename generic template headings (Features, Why Choose Us, Testimonials) to describe what is actually inside.',
  stats: 'Replace unverified round-number brag stats (10K+, 99%) with dated, sourceable metrics or remove the strip.',
  testimonials: 'Swap five-star placeholder quotes from first-name personas for real customer names, links, or case details.',
  emoji: 'Remove decorative emoji from headings and cards; use a single consistent line icon set or plain text.',
  dash: 'Edit out repeated em-dash pauses in short marketing copy so sentences read like a person wrote them.',
  gtext: 'Remove background-clip gradient fills from headlines and let size, weight, and spacing create contrast.',
  orbs: 'Delete the blurred radial color orbs behind the hero; let real product visuals or whitespace frame the type.',
  badge: 'Drop the rounded announcement pill above the headline and let the headline open directly.',
  cards: 'Break up the uniform 3-column icon-title-sentence card grid with varied layouts or actual product views.',
  stock: 'Replace Unsplash, Pexels, and placeholder avatars with real screenshots, photography, or diagrams of your work.',
  palette: 'Move off stock Tailwind indigo/purple button fills and commit to one intentional brand accent.',
  shadcn: 'Override the default shadcn/ui CSS color tokens so the interface does not look like an unedited starter.',
  purple: 'Reduce the purple/indigo dominance above the fold and build from a grounded neutral ramp.',
  'indigo-cta': 'Swap electric indigo/violet UI accents for a more deliberate brand color.',
  'hero-gradient': 'Replace the multi-hue gradient hero wash with calm whitespace or a concrete product visual.',
  lime: 'Tone down the acid-lime highlight pills or reserve them for a single meaningful indicator.',
  darkneon: 'Soften the pure-black + neon-glow contrast into a quieter dark neutral ramp.',
  font: 'Pair a distinctive typeface with deliberate weights instead of shipping the template default font.',
  'code-apology': 'Replace placeholder apology comments with real validation, error handling, or remove unfinished stubs.',
  'code-stub-return': 'Implement the empty function or NotImplementedError throw instead of shipping ceremonial scaffolding.',
  'code-empty-catch': 'Log, recover, or rethrow errors inside catch/except blocks instead of silently swallowing failures.',
  'code-swallowed': 'Propagate errors or surface a typed failure state rather than returning null/empty inside catch.',
  'code-any-flood': 'Replace `any` annotations and casts with real interfaces, generics, or `unknown` narrowing.',
  'code-theater': 'Delete changelog-style narration comments ("Added helper...", "Updated handler...") and let clear names speak.',
  'code-debug': 'Remove leftover debugger statements and temporary debug console.log/print calls.',
  'code-happy-path': 'Wrap fetch() and JSON.parse() in try/catch and verify response.ok before reading payloads.',
  'code-hardcoded': 'Move localhost URLs and API tokens out of source literals into environment variables.',
  'hue-gradient': 'Replace purple-to-blue gradients on surfaces and buttons with neutral surface steps and one solid accent.',
  'colored-glow': 'Remove zero-offset colored box-shadow halos and use subtle neutral shadows or 1px hairlines.',
  'uppercase-eyebrow': 'Switch tracked-out ALL-CAPS eyebrow labels to plain sentence case at normal tracking.',
  'sparkle-badge': 'Drop decorative ✨ sparkles and "New ✨ / Beta 🚀" pills; use quiet plain text only where needed.',
  'loop-motion': 'Remove looping pulse/ping/bounce animations from non-live decorative elements.',
  'hover-bounce': 'Replace transition-all + hover:scale with crisp color or surface transitions.',
  'offgrid-spacing': 'Snap arbitrary pixel spacing values (like mt-[13px]) onto a consistent 4px scale.',
  'shouting-copy': 'Remove exclamation marks and generic "Welcome back!" greetings from interface copy.',
  'prose-buzz': 'Cut AI filler words like delve, tapestry, seamless, elevate, and foster; use plain concrete verbs.',
  'prose-antithesis': 'Drop "It is not just X, it is Y" cadence and state the actual claim directly.',
  'prose-dash': 'Replace repeated em-dash pauses with periods or commas so the prose sounds natural.',
  'prose-emoji': 'Remove decorative bullet emojis and sparkles so the writing carries its own emphasis.',
};

export function formatQuoteText(q: FindingQuote, maxLen = 160): string {
  const raw = typeof q === 'string' ? `\u201c${clipText(q, maxLen)}\u201d` : clipText(q.note, maxLen);
  return raw;
}

export function clipText(s: string, maxLen = 120): string {
  const clean = (s || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1).trim() + '…';
}

export function scoreFindings(findings: Finding[], credits: Credit[]): ScoredResult {
  const merged = new Map<string, Finding>();
  for (const f of findings) {
    const prev = merged.get(f.key);
    if (!prev || f.pts > prev.pts) {
      merged.set(f.key, f);
    }
  }

  const list = [...merged.values()].sort((a, b) => b.pts - a.pts);

  const rawByCat: Record<Category, { pts: number; count: number }> = {
    fingerprint: { pts: 0, count: 0 },
    copy: { pts: 0, count: 0 },
    layout: { pts: 0, count: 0 },
    visual: { pts: 0, count: 0 },
    nitpick: { pts: 0, count: 0 },
  };

  for (const f of list) {
    rawByCat[f.cat].pts += f.pts;
    rawByCat[f.cat].count += 1;
  }

  const byCategory: CategoryBreakdown[] = CATEGORY_ORDER.map((cat) => ({
    cat,
    label: CATEGORY_LABELS[cat],
    pts: Math.min(CAPS[cat], rawByCat[cat].pts),
    cap: CAPS[cat],
    count: rawByCat[cat].count,
  }));

  const pts = byCategory.reduce((sum, item) => sum + item.pts, 0);
  const minus = Math.min(5, credits.reduce((sum, c) => sum + c.pts, 0));
  const rawScore = 100 * (1 - Math.exp(-Math.max(0, pts + 6 - minus) / 32));
  const score = Math.max(2, Math.min(99, Math.round(rawScore)));
  const status: SlopVerdictStatus = score <= 32 ? 'not-slop' : score <= 59 ? 'borderline' : 'slop';

  const verdict = (VERDICTS.find(([max]) => score <= max) ?? VERDICTS[VERDICTS.length - 1])[1];

  const topKey = list[0]?.key;
  const defaultFix =
    (topKey && FIX_ADVICE[topKey]) ||
    (list.length === 0
      ? 'Keep doing what you are doing — nothing major tripped the detector.'
      : `Address "${list[0].label}" first: ${list[0].why}`);

  return {
    score,
    status,
    list,
    credits,
    byCategory,
    pts,
    minus,
    verdict,
    defaultFix,
  };
}

export const STATUS_LABELS: Record<SlopVerdictStatus, string> = {
  'not-slop': 'NOT SLOP',
  borderline: 'BORDERLINE',
  slop: 'AI SLOP',
};

export function formatMarkdownReport(
  name: string,
  result: ScoredResult,
  aiRoast?: { verdict?: string; roasts?: AiRoastItem[]; fix?: string } | null
): string {
  const verdict = aiRoast?.verdict || result.verdict;
  const fix = aiRoast?.fix || result.defaultFix;
  const lines: string[] = [
    `# SlopOrNot Audit: ${name}`,
    ``,
    `- **Status:** ${STATUS_LABELS[result.status]}`,
    `- **Slop Score:** ${result.score}%`,
    `- **Verdict:** ${verdict}`,
    `- **Top Fix:** ${fix}`,
    ``,
    `## Category Breakdown`,
    ...result.byCategory.map((c) => `- **${c.label}:** ${c.pts}/${c.cap} pts (${c.count} findings)`),
    ``,
    `## Findings (${result.list.length})`,
  ];

  if (result.list.length === 0) {
    lines.push(`- No slop patterns triggered.`);
  } else {
    for (const f of result.list) {
      lines.push(`- **${f.label}** (${CATEGORY_LABELS[f.cat]}, +${f.pts} pts): ${f.roast}`);
      for (const q of f.quotes) {
        lines.push(`  - Evidence: ${formatQuoteText(q, 160)}`);
      }
    }
  }

  if (result.credits.length > 0) {
    lines.push(``, `## Credits (−${result.minus} pts)`);
    for (const c of result.credits) {
      lines.push(`- **${c.label}** (−${c.pts} pts): ${c.detail}`);
    }
  }

  return lines.join('\n');
}
