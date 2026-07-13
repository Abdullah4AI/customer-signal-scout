# Customer Signal Scout

An installable **Codex skill** that turns a startup URL or product description into a shortlist of evidence-backed early customers.

Instead of generating generic lead lists, it looks for current public signals such as active pain, migration attempts, tool-switching, budget, hiring, and direct evaluation intent. Every prospect keeps its source, date, scoring rationale, and a low-pressure personalized opener.

## What it adds

- **Multi-source research plan** across GitHub, Reddit, Hacker News, product communities, forums, job posts, reviews, and the open web
- **Five-part transparent scoring** for fit, intent, authority, reachability, and freshness
- **Evidence freshness controls** with visible stale-signal warnings
- **Cross-source deduplication** and corroborating-evidence merging
- **Compliance guardrails** against guessed emails, private data, and unsupported identity claims
- **Outreach variants** for curiosity, problem validation, and founder-led invitations
- **Searchable HTML dashboard** with score, signal, source, and freshness filters
- **CRM exports** in JSON and CSV plus a Markdown outreach queue
- **Offline fixture mode** for reproducible demos and tests
- **Zero runtime dependencies** beyond Node.js 20+

## Install

Install directly from GitHub:

```bash
npx --yes github:Abdullah4AI/customer-signal-scout install
```

Or clone and install locally:

```bash
git clone https://github.com/Abdullah4AI/customer-signal-scout.git
cd customer-signal-scout
npm run install-skill
```

The default destination is `~/.codex/skills/find-first-customers`. Override it with:

```bash
customer-signal-scout install --target /path/to/skills/find-first-customers
```

## Use with Codex

Example prompts:

```text
Use find-first-customers for https://example.com and find 15 US developer teams showing active migration pain in the last 60 days.
```

```text
Find early customers for this product description. Prioritize direct buying signals, include source evidence, and create the HTML plus CSV report.
```

The skill guides Codex through ICP definition, public-signal research, qualification, deduplication, safe outreach writing, and deterministic report generation.

## Build a report directly

The renderer accepts a structured JSON file and produces a complete report bundle:

```bash
node skill/find-first-customers/scripts/build-report.mjs \
  --input fixtures/demo-prospects.json \
  --out demo-report
```

Validate without writing outputs:

```bash
node src/cli.mjs validate --input fixtures/demo-prospects.json
```

## Report bundle

| File | Purpose |
|---|---|
| `report.html` | Self-contained dashboard with client-side search and filters |
| `prospects.json` | Normalized and deduplicated prospect records |
| `prospects.csv` | CRM-ready rows |
| `outreach.md` | Three evidence-specific opener variants per prospect |
| `summary.json` | Coverage, score bands, stale count, and source/signal mix |

## Data and safety

Customer Signal Scout is designed for public, professional research. It does not guess email addresses, expose private contact details, or send outreach. Source availability and platform rules remain your responsibility; verify top prospects before contacting anyone.

## Development

```bash
npm test
npm run check
```

`npm run check` validates the fixture, runs the tests, and builds the demo report end to end.

## License

MIT
