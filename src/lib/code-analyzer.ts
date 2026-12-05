import { clipText } from './scoring';
import type { Category, Credit, Finding, FindingQuote } from './types';

export const SAMPLE_SLOP_CODE = `// Added helper function to fetch user profile safely
async function fetchUserProfile(userId: any, options: any): Promise<any> {
  // In a real implementation, validate the token and handle rate limits
  const res = await fetch('http://localhost:3001/api/users/' + userId);
  const data = await res.json();
  return data;
}

// Updated sync handler for demo purposes
export async function syncWorkspace(payload: Record<string, unknown>) {
  try {
    const parsed = JSON.parse(payload.raw as string);
    console.log('=== debug sync ===', parsed);
    return parsed as any;
  } catch (err) {}
}

export async function deleteAccount() {
  // Simplified for now - replace with actual database deletion later
  throw new Error('Not implemented yet');
}
`;

interface LineEntry {
  num: number;
  text: string;
}

function parseDiffAddedLines(raw: string): { lines: LineEntry[]; isDiff: boolean } {
  const rawLines = raw.split(/\r?\n/);
  const isDiff = rawLines.some((l) => /^diff --git\s/.test(l) || /^@@\s+-\d+/.test(l));
  if (!isDiff) {
    return {
      isDiff: false,
      lines: rawLines.map((text, idx) => ({ num: idx + 1, text })),
    };
  }

  const out: LineEntry[] = [];
  let newLineNum = 1;
  for (const line of rawLines) {
    const hunk = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
    if (hunk) {
      newLineNum = Number(hunk[1]) || 1;
      continue;
    }
    if (/^(diff --git|index |--- |\+\+\+ |\\ No newline)/.test(line)) {
      continue;
    }
    if (line.startsWith('+')) {
      out.push({ num: newLineNum, text: line.slice(1) });
      newLineNum++;
    } else if (!line.startsWith('-')) {
      newLineNum++;
    }
  }
  return { isDiff: true, lines: out };
}

function detectLanguage(text: string): 'Python' | 'TypeScript' | 'JavaScript' | 'Copy' {
  if (/^\s*(?:def |class \w+\(|from \S+ import |import \w+|except\b.*:)/m.test(text)) {
    return 'Python';
  }
  if (/:\s*(?:any|string|number|boolean|unknown|void|Promise<|Record<)\b|\binterface\s+\w+|\btype\s+\w+\s*=|\bas\s+\w+/.test(text)) {
    return 'TypeScript';
  }
  if (/(?:\b(?:const|let|var|function|return|import|export|async|await)\b|=>|\{|\};)/.test(text)) {
    return 'JavaScript';
  }
  return 'Copy';
}

// Mask comments while keeping string literals intact and preserving line count
function maskCommentsPreservingLines(src: string, isPython: boolean): string {
  let out = '';
  let i = 0;
  const n = src.length;
  let quote: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < n) {
    const ch = src[i];
    const next = src[i + 1] || '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        out += '\n';
      } else {
        out += ' ';
      }
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    if (!isPython && ch === '/' && next === '/') {
      inLineComment = true;
      out += '  ';
      i += 2;
      continue;
    }

    if (!isPython && ch === '/' && next === '*') {
      inBlockComment = true;
      out += '  ';
      i += 2;
      continue;
    }

    if (isPython && ch === '#') {
      inLineComment = true;
      out += ' ';
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function lineNumAt(lines: LineEntry[], joinedText: string, charIndex: number): { num: number; text: string } {
  const prefix = joinedText.slice(0, charIndex);
  const idx = prefix.split('\n').length - 1;
  const entry = lines[Math.min(Math.max(0, idx), Math.max(0, lines.length - 1))];
  return entry || { num: 1, text: '' };
}

export function analyzeCode(rawInput: string): {
  findings: Finding[];
  credits: Credit[];
  linesCount: number;
  isDiff: boolean;
  language: 'Python' | 'TypeScript' | 'JavaScript' | 'Copy';
} {
  const { isDiff, lines } = parseDiffAddedLines(rawInput);
  const joined = lines.map((l) => l.text).join('\n');
  const language = detectLanguage(joined);
  const isPython = language === 'Python';
  const codeOnly = maskCommentsPreservingLines(joined, isPython);
  const linesCount = Math.max(1, lines.length);

  const findings: Finding[] = [];
  const credits: Credit[] = [];

  const add = (
    cat: Category,
    key: string,
    label: string,
    pts: number,
    roast: string,
    why: string,
    quotes: FindingQuote[]
  ) => {
    findings.push({
      cat,
      key,
      label,
      pts: Math.round(pts),
      roast,
      why,
      quotes: quotes.slice(0, 3),
    });
  };

  const credit = (label: string, pts: number, detail: string) => {
    credits.push({ label, pts, detail });
  };

  const quoteAt = (charIndex: number): FindingQuote => {
    const entry = lineNumAt(lines, joined, charIndex);
    return { note: `L${entry.num}: ${clipText(entry.text, 110)}` };
  };

  // 1. Apology comments (from slop-check apology-comments)
  const stubWord = 'placeholder|stub|dummy|mock implementation';
  const apologyRe = new RegExp(
    `(?:in a real implementation|in production (?:you|we) would|simplified for now|for demo purposes|TODO\\s*:\\s*(?:proper|implement|real)|not (?:yet )?implemented(?: yet)?\\b|(?:${stubWord})[^\\n]{0,40}\\b(?:implementation|for now|until|replace|real |actual|later|instead))`,
    'gi'
  );
  const apologyHits = [...joined.matchAll(apologyRe)];
  if (apologyHits.length > 0) {
    add(
      'fingerprint',
      'code-apology',
      'Apology comments',
      Math.min(18, 10 + apologyHits.length * 4),
      'The comment narrates the implementation it chose not to write.',
      'AI-assisted code frequently leaves polite excuses ("in a real implementation", "simplified for now") in place of actual logic.',
      apologyHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 2. Stub function bodies
  const stubBodyRe =
    /throw\s+new\s+Error\(\s*['"`][^'"`\n]*(?:not\s+implemented|todo|stub)[^'"`\n]*['"`]\s*\)|raise\s+NotImplementedError\b|=>\s*\{\s*\}|def\s+\w+\([^)]*\)\s*:\s*\n\s*pass\b/gi;
  const stubHits = [...codeOnly.matchAll(stubBodyRe)];
  if (stubHits.length > 0) {
    add(
      'fingerprint',
      'code-stub-return',
      'Stub function bodies',
      Math.min(16, 8 + stubHits.length * 3),
      'Functions with signatures, docstrings, and nothing inside.',
      'Placeholder throws or empty function bodies ship unfinished scaffolding disguised as completed modules.',
      stubHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 3. Empty catch / except blocks
  const emptyCatchRe =
    /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\.catch\(\s*(?:\([^)]*\)|[a-zA-Z_$][\w$]*)?\s*=>\s*\{\s*\}\s*\)|except\b[^:\n]*:\s*\n\s*pass\b/g;
  const emptyCatchHits = [...codeOnly.matchAll(emptyCatchRe)];
  if (emptyCatchHits.length > 0) {
    add(
      'layout',
      'code-empty-catch',
      'Empty catch block',
      Math.min(16, 9 + emptyCatchHits.length * 3),
      'An error happened and the code politely looked the other way.',
      'Empty catch/except handlers silently swallow runtime failures, making bugs invisible in production.',
      emptyCatchHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 4. Swallowed errors (log & return null/false/[])
  const swallowedRe =
    /\bcatch\s*\([^)]*\)\s*\{\s*(?:console\.(?:log|warn|error)\([^)]*\);?\s*)return\s+(?:null|false|undefined|\[\]|\{\})\s*;?\s*\}/g;
  const swallowedHits = [...codeOnly.matchAll(swallowedRe)];
  if (swallowedHits.length > 0) {
    add(
      'layout',
      'code-swallowed',
      'Swallowed error',
      10,
      'Caught the error, printed a shrug, and returned null.',
      'Returning null or an empty array inside a catch block hides failures from callers instead of propagating or recovering.',
      swallowedHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 5. TypeScript `any` flood
  const anyRe = /:\s*any\b|\bas\s+any\b|\bany\s*\[|<\s*any\s*>|\bunknown\s+as\b/g;
  const anyHits = [...codeOnly.matchAll(anyRe)];
  const anyDensity = (anyHits.length * 100) / linesCount;
  if (anyHits.length >= 2 && anyDensity >= 2.5) {
    add(
      'layout',
      'code-any-flood',
      'Type amnesia (any)',
      Math.min(14, 7 + anyHits.length * 2),
      'The type system has been asked to wait outside.',
      `${anyHits.length} \`any\` escape hatches in ${linesCount} lines erase the safety TypeScript was added to provide.`,
      anyHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 6. Enhancement theater comments
  const theaterRe =
    /(?:^|\n)\s*(?:\/\/|#)\s*(?:Added|Updated|Improved|Refactored|Helper function to|Handle|Ensure|Validate)\s+[^\n]{6,}/g;
  const theaterHits = [...joined.matchAll(theaterRe)];
  if (theaterHits.length >= 2) {
    add(
      'copy',
      'code-theater',
      'Enhancement theater',
      Math.min(12, 5 + theaterHits.length * 2),
      'Comments narrating every diff like a changelog.',
      'LLM edits often leave narration comments ("Added helper...", "Updated handler...") that restate what the next line already says.',
      theaterHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 7. Debug residue
  const debugRe =
    /\bdebugger\b|console\.log\([^)\n]*(?:debug|test|here|todo|fixme|===)[^)\n]*\)|print\([^)\n]*(?:debug|test|here|===)[^)\n]*\)/gi;
  const debugHits = [...codeOnly.matchAll(debugRe)];
  if (debugHits.length > 0) {
    add(
      'nitpick',
      'code-debug',
      'Debug residue',
      Math.min(10, 5 + debugHits.length * 2),
      'Console breadcrumbs left at the crime scene.',
      'Leftover debugger statements and marker logs indicate the snippet was copied before cleanup.',
      debugHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 8. Happy-path-only network/JSON I/O
  const ioRe = /\b(?:fetch|JSON\.parse)\s*\(/g;
  const ioHits = [...codeOnly.matchAll(ioRe)];
  const hasGuard = /\btry\s*\{|\.ok\b|\.catch\s*\(/i.test(codeOnly);
  if (ioHits.length > 0 && !hasGuard) {
    add(
      'layout',
      'code-happy-path',
      'Happy-path-only I/O',
      8,
      'Assumes the network never drops and JSON is always valid.',
      'Calls fetch() or JSON.parse() with no try/catch, .catch(), or response.ok check.',
      ioHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 9. Hardcoded config / secrets / localhost URLs
  const hardcodedRe = /['"`](?:https?:\/\/(?:localhost|127\.0\.0\.1):\d+[^'"`\s]*|sk-[a-zA-Z0-9]{12,})['"`]/g;
  const hardcodedHits = [...codeOnly.matchAll(hardcodedRe)];
  if (hardcodedHits.length > 0) {
    add(
      'nitpick',
      'code-hardcoded',
      'Hardcoded environment literal',
      7,
      'An environment variable without the variable part.',
      'Hardcoded localhost ports or secret-shaped tokens tie the code to one local machine.',
      hardcodedHits.slice(0, 3).map((m) => quoteAt(m.index ?? 0))
    );
  }

  // 10. Plain copy / AI prose checks (also runs when users paste marketing text, essays, or prompts)
  const buzzRe =
    /\b(?:delve|tapestry|seamless(?:ly)?|elevate|unlock|revolutioniz(?:e|ing)|game[- ]?chang(?:er|ing)|supercharge|foster|testament|ever[- ]?evolving|landscape|unleash|empower(?:ing)?|synergy|transformative|cutting[- ]?edge|next[- ]?gen|in today['’]s fast[- ]paced)\b/gi;
  const buzzHits = [...joined.matchAll(buzzRe)];
  if (buzzHits.length >= 2 || (language === 'Copy' && buzzHits.length >= 1)) {
    const uniq = Array.from(new Set(buzzHits.map((m) => m[0].toLowerCase())));
    add(
      'copy',
      'prose-buzz',
      'AI copy buzzwords',
      Math.min(20, 6 + uniq.length * 4),
      'Reads like a keynote written by autocomplete.',
      'Repeated LLM favourite filler words inflate tone without adding concrete facts.',
      uniq.slice(0, 4).map((w) => ({ note: `Repeated buzzword: "${w}"` }))
    );
  }

  const antithesisRe =
    /\b(?:it['’]s|it is|this is|we['’]re|they['’]re)\s+not\s+(?:just|merely|only)\b[^.\n]{3,80}\b(?:it['’]s|it is|but|it becomes)\b/gi;
  const antiHits = [...joined.matchAll(antithesisRe)];
  if (antiHits.length > 0) {
    add(
      'copy',
      'prose-antithesis',
      '"Not just X, it is Y" cadence',
      Math.min(16, 8 + antiHits.length * 4),
      'The official sentence structure of every AI launch post.',
      'Repeated contrast-framing clichés make prose sound generated rather than authored.',
      antiHits.slice(0, 2).map((m) => ({ note: clipText(m[0], 110) }))
    );
  }

  const emDashCount = (joined.match(/\u2014/g) || []).length;
  if (language === 'Copy' && emDashCount >= 2) {
    add(
      'nitpick',
      'prose-dash',
      'Em-dash overuse',
      Math.min(12, 4 + emDashCount * 2),
      'Every second sentence pauses dramatically for effect.',
      'Heavy em-dash density in short copy is a strong statistical habit of LLM drafts.',
      [{ note: `${emDashCount} em dashes in ${linesCount} line(s)` }]
    );
  }

  const emojiHits = joined.match(/\p{Extended_Pictographic}/gu) || [];
  if (emojiHits.length >= 2) {
    add(
      'copy',
      'prose-emoji',
      'Decorative emoji spam',
      Math.min(12, 4 + emojiHits.length * 2),
      'Sparkles and rockets doing the heavy lifting for the prose.',
      'Decorative emojis sprinkled across headings or lists are a classic generated-copy tell.',
      [{ note: `${emojiHits.length} decorative emojis found (${emojiHits.slice(0, 6).join(' ')})` }]
    );
  }

  // Positive credits
  if (
    (/\btry\s*\{[\s\S]*\bcatch\b/.test(codeOnly) || /\btry\s*:[\s\S]*\bexcept\b/.test(codeOnly) || /\.ok\b/.test(codeOnly)) &&
    emptyCatchHits.length === 0 &&
    swallowedHits.length === 0
  ) {
    credit('Explicit error handling', 5, 'Uses guarded try/catch or status checks without swallowing failures.');
  }

  if (language === 'TypeScript' && anyHits.length === 0 && linesCount >= 8) {
    credit('Clean TypeScript types', 4, 'Typed signatures without any-cast escape hatches.');
  }

  if (linesCount >= 20 && apologyHits.length === 0 && stubHits.length === 0) {
    credit('No apology comments', 4, 'Zero placeholder stubs or "in a real implementation" excuses.');
  }

  return {
    findings,
    credits,
    linesCount,
    isDiff,
    language,
  };
}
