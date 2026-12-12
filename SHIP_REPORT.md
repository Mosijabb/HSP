# HSP Solvent Optimizer: ship report

_Updated 2026-12-12._ Central report: `~/projects/PORTFOLIO_REPORT.md`.

**Status:** Ready to ship (client-side app, no backend).

## Decisions and notes

- Kept independent: a scientific tool with no accounts or external services. LabFlow may link to it for solvent selection (roadmap), with no merge.
- No API keys or providers, so Settings only covers the app's own preferences.

## Verification

| Check | Result |
|---|---|
| Tests | ✅ 261 unit (2026-12-12); 8 e2e in the previous cycle |
| Security | ✅ no backend, CSP via vercel.json |

## Owner actions

1. Second-source the 42 single-source solvent rows before publication use.
2. Deploy on Vercel (static).
