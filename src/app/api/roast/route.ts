import { NextResponse } from 'next/server';
import { clipText } from '@/lib/scoring';
import type { AiRoastResponse, PageDigest } from '@/lib/types';

export const maxDuration = 25;

const SYSTEM_PROMPT = `You are a sharp, deadpan design critic writing a brief roast of a website based on an automated AI-slop audit.
Rules:
- Never use em dashes or en dashes. Use commas or periods instead.
- Never use emojis.
- Keep sentences short, dry, specific, and grounded in the evidence provided.
- Never invent facts, numbers, or quotes not present in the input.
- Return valid JSON strictly matching:
{
  "verdict": "short lowercase-friendly 4-8 word verdict headline, no trailing period",
  "roasts": [
    { "line": "one punchy observation (max 150 chars)", "evidence": "short quote or metric from findings/page (max 85 chars)" }
  ],
  "fix": "one concrete highest-leverage fix (max 155 chars)"
}`;

// Lightweight per-instance rate limit (20 calls/hour per IP)
const rateMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || entry.resetAt < now) {
    rateMap.set(ip, { count: 1, resetAt: now + 3_600_000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count += 1;
  return true;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return clipText(
    String(raw || '')
      .replace(/\s*[\u2014\u2013]\s*/g, ', ')
      .replace(/\p{Extended_Pictographic}/gu, ''),
    maxLen
  );
}

interface RoastRequestBody {
  site?: string;
  mode?: 'url' | 'shot' | 'code';
  score?: number;
  findings?: Array<{ pattern: string; points: number; evidence: string[] }>;
  credits?: string[];
  pageDigest?: PageDigest | null;
}

async function callOpenRouter(userPayload: string): Promise<{ raw: string; model: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY!;
  const model = process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-001';
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 18000);

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPayload },
        ],
        response_format: { type: 'json_object' },
        max_tokens: 420,
      }),
    });
    if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content || '';
    return { raw, model: data.model || model };
  } finally {
    clearTimeout(id);
  }
}

async function callGemini(userPayload: string): Promise<{ raw: string; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY!;
  const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 18000);

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userPayload }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          maxOutputTokens: 420,
        },
      }),
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return { raw, model };
  } finally {
    clearTimeout(id);
  }
}

export async function POST(req: Request) {
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

  if (!hasOpenRouter && !hasGemini) {
    return NextResponse.json<AiRoastResponse>({ available: false });
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(ip)) {
    return NextResponse.json<AiRoastResponse>({ available: false });
  }

  let body: RoastRequestBody;
  try {
    body = (await req.json()) as RoastRequestBody;
  } catch {
    return NextResponse.json<AiRoastResponse>({ available: false });
  }

  const evidencePayload = JSON.stringify({
    site: body.site || 'unknown',
    input:
      body.mode === 'shot'
        ? 'a screenshot, so only visual colour checks ran'
        : body.mode === 'code'
          ? 'a pasted code snippet, git diff, or text block'
          : 'a website URL',
    score: body.score ?? 0,
    score_meaning: 'percent AI slop, 0 to 100, already final',
    findings: (body.findings || []).slice(0, 10),
    credits: body.credits || [],
    page: body.mode === 'url' ? body.pageDigest : undefined,
  });

  try {
    const { raw, model } = hasOpenRouter
      ? await callOpenRouter(evidencePayload)
      : await callGemini(evidencePayload);

    const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(cleaned) as {
      verdict?: string;
      roasts?: Array<{ line?: string; evidence?: string }>;
      fix?: string;
    };

    const verdict = sanitizeText(parsed.verdict, 72).replace(/[.!]+$/, '');
    const roasts = (Array.isArray(parsed.roasts) ? parsed.roasts : [])
      .map((item) => ({
        line: sanitizeText(item?.line, 160),
        evidence: sanitizeText(item?.evidence, 90),
      }))
      .filter((item) => item.line.length > 0)
      .slice(0, 3);
    const fix = sanitizeText(parsed.fix, 160);

    if (!verdict || roasts.length === 0) {
      return NextResponse.json<AiRoastResponse>({ available: false });
    }

    return NextResponse.json<AiRoastResponse>({
      available: true,
      verdict,
      roasts,
      fix,
      model: model.split('/').pop()?.replace(/[-_:]/g, ' ') || model,
    });
  } catch {
    return NextResponse.json<AiRoastResponse>({ available: false });
  }
}
