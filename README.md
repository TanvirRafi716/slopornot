<div align="center">

# SlopOrNot

**Design, copy, and code pattern auditor.**  
Feed it a live URL, a viewport screenshot, a git diff, or pasted copy — it weighs the evidence, prints an itemized receipt, and stamps a verdict.

[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-f0368a?style=flat-square)](https://tanvirrafi716.github.io/slopornot/)
[![Next.js](https://img.shields.io/badge/Next.js-15-18213f?style=flat-square)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-2b4fe0?style=flat-square)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-18213f?style=flat-square)](https://www.typescriptlang.org/)

[Open Live App](https://tanvirrafi716.github.io/slopornot/) · [Report Bug](https://github.com/TanvirRafi716/slopornot/issues)

</div>

---

## Overview

**SlopOrNot** inspects web pages, screenshots, source diffs, and marketing text for repeatable template and AI-generation patterns. Rather than guessing intent, it scores concrete evidence across five capped categories, offsets findings with earned craft credits, and outputs a shareable Risograph-styled proof receipt.

## Capabilities

| Input Mode | What It Analyzes | Output |
| :--- | :--- | :--- |
| **URL** | Rendered DOM, generator fingerprints, starter meta tags, marketing copy tropes, layout repetition, and viewport pixels | Itemized receipt, interactive pixel X-ray split, category weights, and evidence ledger |
| **Image** | Uploaded or pasted `PNG`, `JPG`, or `WebP` screenshots for default AI purple/indigo/neon/lime colour dominance | Interactive draggable X-ray heatmap vs. original split view and pixel ratio telemetry |
| **Diff / Text** | TypeScript, JavaScript, Python snippets, unified `git diff` hunks, or plain prose/marketing copy | Flags apology comments, empty catches, `any` floods, hardcoded localhosts, buzzword density, antithesis cadence, em-dash overuse, and emoji spam |

### Highlights

- **Interactive Risograph UI**: Variable-font tilting balance (`Slop` vs. `not?`), tactile press feed chute with optical crop-marks, serrated printed receipt animation, rubber verdict stamp, and a 60fps cursor-responsive magnetic needle & two-drum ink ribbon canvas.
- **Roast & Serious Modes**: Toggle between deadpan roasts (with mode-aware variations and an **Another roast** cycler) and neutral technical summaries.
- **Shareable Exports**: Download a 2x Retina **Stamped Receipt PNG** directly from the canvas or copy a structured **Markdown report** to your clipboard.
- **Works Static or Server-Side**: Runs full API routes on Node/Vercel, and seamlessly falls back to 100% client-side inspection on static hosts like GitHub Pages.

## Scoring Model

Findings are deduplicated, grouped into five capped categories (`Signature`, `Copy`, `Layout & code`, `Visual`, `Nitpicks`), offset by up to `5` craft credit points, and mapped onto a 0–100 curve:

```text
score = round(100 × (1 − e^(−max(0, points + 6 − credits) / 32)))
```

| Score Range | Stamp | Interpretation |
| :--- | :--- | :--- |
| `0% – 32%` | **Not slop** | Intentional craft; minimal or no template tells |
| `33% – 59%` | **Maybe** | Mixed signals; some default patterns present |
| `60% – 100%` | **Slop** | Heavy concentration of repeatable AI/template patterns |

## Quick Start

### Prerequisites

- Node.js `18.18+` or `20+`
- npm `9+`

### Run Locally

```bash
git clone https://github.com/TanvirRafi716/slopornot.git
cd slopornot
npm install
npm run dev
```

Visit `http://localhost:3000`. Press `/` anywhere on the page to jump straight into the URL input, or paste an image directly from your clipboard.

### Optional AI Second-Opinion Notes

Copy `.env.example` to `.env.local` and configure either provider to enable `/api/roast` critic notes when running on a Node/Vercel server:

```env
OPENROUTER_API_KEY=your_key_here
# or
GEMINI_API_KEY=your_key_here
```

## Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── analyze/route.ts    # Server-side URL & markup inspection endpoint
│   │   └── roast/route.ts      # Optional AI critic second-opinion endpoint
│   ├── globals.css             # Tokenized Risograph design system & motion rules
│   ├── layout.tsx              # Bricolage Grotesque + IBM Plex Mono font setup
│   └── page.tsx                # Entry route
├── components/
│   ├── SlopAuditApp.tsx        # Main interactive balance, press chute & receipt UI
│   ├── PixelSplitStage.tsx     # Draggable original vs. pixel-heatmap X-ray viewer
│   └── RisoFieldCanvas.tsx     # 60fps magnetic proof-needles & two-drum ink ribbon
└── lib/
    ├── analyzer.ts             # Cheerio DOM, copy & fingerprint analyzer
    ├── code-analyzer.ts        # Code, git diff & plain copy pattern analyzer
    ├── pixels.ts               # Viewport colour/neon pixel heuristics
    ├── scoring.ts              # Category caps, scoring curve, roast pools & Markdown
    ├── visuals.ts              # X-ray overlay & 2x Stamped Receipt PNG exporter
    └── types.ts                # Shared TypeScript interfaces
```

## Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript 5.8
- **Parsing**: Cheerio
- **Graphics & Export**: HTML5 2D Canvas API (pixel X-ray, receipt PNG rendering, cursor-reactive field)
- **Typography**: `Bricolage Grotesque` (variable `opsz`, `wdth`) & `IBM Plex Mono`

## Author

Developed by **Tanvir Rafi** — [GitHub](https://github.com/TanvirRafi716)
