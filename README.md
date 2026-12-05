# SlopOrNot

Design, copy, and code pattern auditor. Feed it a live URL, a viewport screenshot, a git diff, or pasted copy — it weighs the evidence, prints an itemized receipt, and stamps a verdict.

**Live demo:** https://tanvirrafi716.github.io/slopornot/

## What it checks

- **URLs**: Inspects rendered markup, generator fingerprints, generic marketing copy, template layout habits, and viewport pixels.
- **Screenshots**: Scans uploaded or pasted PNG/JPG/WebP captures for default AI palette/neon tells with an interactive X-ray split viewer.
- **Code diffs & pasted copy**: Flags apology comments, empty catch blocks, `any` floods, hardcoded localhost literals, plus AI prose habits (buzzwords, antithesis clichés, em-dash overuse, decorative emoji spam).
- **Receipts & exports**: Prints a serrated Risograph receipt with itemized points, credits, formula breakdown, mode-aware roasts (`Roast` / `Serious` + `Another roast`), Markdown copy, and 2x PNG receipt export.

## How scoring works

Findings are grouped and capped across five categories (`Signature`, `Copy`, `Layout & code`, `Visual`, `Nitpicks`), offset by earned craft credits, and mapped onto a 0–100 scale:

```text
score = round(100 * (1 - exp(-max(0, points + 6 - credits) / 32)))
```

- `0–32%` — Not slop
- `33–59%` — Maybe
- `60–100%` — Slop

## Local development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Optional AI critic notes

Copy `.env.example` to `.env.local` and set either `OPENROUTER_API_KEY` or `GEMINI_API_KEY` to enable the `/api/roast` second-opinion critic notes when running on a Node/Vercel host.

## Tech stack

- Next.js 15 (App Router) + React 19 + TypeScript
- Cheerio for HTML/DOM inspection
- HTML5 Canvas for pixel X-ray analysis, receipt PNG rendering, and interactive background motion

## Author

Developed by **Tanvir Rafi** ([@TanvirRafi716](https://github.com/TanvirRafi716)).
