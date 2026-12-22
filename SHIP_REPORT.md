# HSP Solvent Optimizer: ship report

_Updated 2026-12-22._ Central report: `~/projects/PORTFOLIO_REPORT.md`.

**Status:** Ready to ship (client-side app, no backend).

## Decisions and notes

- Kept independent: a scientific tool with no accounts or external services. LabFlow may link to it for solvent selection (roadmap), with no merge.
- No API keys or providers, so Settings only covers the app's own preferences.

## Fixed in this pass

- Focus or scroll-to-result could push the app header off screen.
- "Skip to content" left the current page for Explore.
- Starring a solvent in its details marked the row as edited.
- Undoing a solvent delete lost its immiscible pairs; bulk delete had no undo.
- Changed HSP values kept their "cross-checked" mark (form edit and CSV import).
- Optimize was cut off on phones, and phones had no labelled navigation or help.
- Offline download reduced from 8.0 MB to 4.3 MB (smaller Plotly bundle, unused modules dropped).

## Verification

| Check | Result |
|---|---|
| Types, lint, format | ✅ |
| Unit tests | ✅ 268 |
| End-to-end tests | ✅ 18: workflows, PDF report, axe WCAG A/AA on 6 pages, phone layout, offline |
| Security | ✅ no backend, CSP via vercel.json; 4 moderate npm advisories in build-time tooling only (docs/DECISIONS.md E3) |

## Owner actions

1. Second-source the 42 single-source solvent rows before publication use.
2. Commit and push to `main` (deploys to production on Vercel), then check offline use on the live site.
