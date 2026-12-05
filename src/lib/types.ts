export type Category = 'fingerprint' | 'copy' | 'layout' | 'visual' | 'nitpick';

export type SlopVerdictStatus = 'not-slop' | 'borderline' | 'slop';

export type FindingQuote = string | { note: string };

export interface Finding {
  cat: Category;
  key: string;
  label: string;
  pts: number;
  roast: string;
  why: string;
  quotes: FindingQuote[];
}

export interface Credit {
  label: string;
  pts: number;
  detail: string;
}

export interface PageDigest {
  title: string;
  description: string;
  headings: string[];
  excerpt: string;
}

export interface CategoryBreakdown {
  cat: Category;
  label: string;
  pts: number;
  cap: number;
  count: number;
}

export interface AnalyzeApiResponse {
  host: string;
  url: string;
  source: 'rendered' | 'direct' | 'static' | 'js bundle' | 'blocked';
  markupKb: number;
  findings: Finding[];
  credits: Credit[];
  fromBundle: boolean;
  words: number;
  screenshotDataUrl: string | null;
  pageDigest: PageDigest | null;
}

export interface ScoredResult {
  score: number;
  status: SlopVerdictStatus;
  list: Finding[];
  credits: Credit[];
  byCategory: CategoryBreakdown[];
  pts: number;
  minus: number;
  verdict: string;
  defaultFix: string;
}

export interface AiRoastItem {
  line: string;
  evidence: string;
}

export interface AiRoastResponse {
  available: boolean;
  verdict?: string;
  roasts?: AiRoastItem[];
  fix?: string;
  model?: string;
}
