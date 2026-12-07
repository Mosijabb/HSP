# HSP Solvent Optimizer: build report

**Date:** 2026-12-07 · **Version:** 3.0.0 · **Repository:** `/home/mosi/projects/HSP` (moved from `/home/mosi/HSP`), 9 commits on `main`, one per build step.

This report covers what was found, what was built, how it was verified, the decisions
taken, and what is still open.

---

## 1. What already existed (step 1)

None of the earlier versions were in `/home/mosi/HSP`. Four lineages were recovered and
archived in [`legacy/`](legacy/README.md). They were copied; the originals were not moved.

| Lineage | What it is | Recovered from |
|---|---|---|
| **L0** | VB.NET + Microsoft Solver Foundation, the program behind the 2018/2019 papers | Code excerpt printed in the 2018 paper, transcribed. The full source and its 234-solvent DB were not on the machine. |
| **L1** | Python/Tkinter desktop app v2.1 (`hsp_app_v2.py`, 105 solvents, 46 polymers, 6 tabs) | Rebuilt word for word from the Claude.ai data export |
| **L2** | Static web "Hansen Solvent Finder" (`index.html` + `predict.html`) | Rebuilt from the Claude.ai data export |
| **L3** | OpenHSP Lab 1.0.0 (React/TS, exact active-set solver) | `~/Documents/Codex/…/openhsp-lab` |

All four use the same formulas (Ra with the factor 4, linear volume-fraction mixing,
RED = Ra/R0). They differ in solver accuracy, enumeration, ranking and the extra models.
The full audit is in [`docs/EXISTING_APP.md`](docs/EXISTING_APP.md).

### Defects found in the earlier versions

| # | Version | Defect |
|---|---|---|
| 1 | L1 | Crashes (`ZeroDivisionError`) on its own default PA66 run with 2 components |
| 2 | L1 | The fit display shows parameters rounded to 2 decimals that misclassify 3–4 of 30 boundary solvents, while the label says "100 % accuracy" |
| 3 | L1 | Duplicate solvent rows, solids listed as solvents, 16 "estimated" polymers |
| 4 | L1 / L2 | The two solvent databases disagree on 10 solvents |
| 5 | L2 | The 4-component solver has a Cramer's-rule transposition bug, so some quaternary results are wrong (by up to 1.7 MPa½). It also omits ternaries when k = 4 and rejects rather than constrains min-fraction violations. |
| 6 | L0 | The printed loops screen only index-adjacent solvent sets: exactly the 81,085 reported in the papers, out of ~1.2 × 10⁸ possible |
| 7 | L0 | The PA66 table's ΔP labels sometimes name solvents that are not in the blend |

## 2. Decisions you made (2026-12-07)

1. **Fitting.** HSPiP-style desirability (DATA FIT) is the default; the legacy v2.1
   objective can be selected to reproduce old fits.
2. **Ranking.** By Ra/RED. ΔP is an optional column and filter, with a one-click legacy
   order (ΔP → Ra → health).
3. **Legacy health index (φ-weighted NFPA).** Computed, but shown only as an opt-in,
   labelled column with a caveat.
4. **Temperature correction, evaporation path and immiscible-pair filter.** Ported as
   opt-in features marked experimental.

Every other decision, scientific and engineering, is logged in
[`docs/DECISIONS.md`](docs/DECISIONS.md) (D1–D16, E1–E8).

## 3. What was built

- **Stack:** Vite 8, React 19, TypeScript 6 (strict, `noUncheckedIndexedAccess`),
  Tailwind 4 + shadcn/ui, Plotly (lazy-loaded), Zustand, Dexie, Papa Parse, jsPDF, a Web
  Worker, vite-plugin-pwa, Vitest, Playwright, ESLint and Prettier, with GitHub Actions CI
  and `vercel.json`.
- **Scientific core (`src/core`, pure TS).**
  - Ra, RED and its classification.
  - Mixing, including mass ↔ volume conversion.
  - An exact bounded-simplex QP for 1–5 components: face enumeration with a QR null-space
    solve and KKT early stopping.
  - Exhaustive constrained blend search: boiling point, flags, fractions, ΔP, RED, cost
    weight, immiscible pairs.
  - Target-set mode (worst-case selectivity margin).
  - Desirability and legacy sphere fitting, with R0 found exactly for each centre, and
    seeded DE + Nelder–Mead.
  - The legacy models, and the `predictHSP()` stub.
  - Every function has a JSDoc formula and reference.
- **Data.**
  - `src/data/solvents.json`: 180 solvents with Hansen (2007) values, a prominent
    verification notice, and per-row provenance and cross-check status.
  - IndexedDB persistence with reset to defaults.
  - CSV import/export with templates and row-level errors.
  - Versioned project JSON.
- **Pages:**
  - **Explore:** 3-D space, 2-D projections, RED bars, ranking table, compare mode.
  - **Fit:** worker fit with diagnostics and convergence.
  - **Optimize:** blends, target-set mode, blend explorer with ternary/binary maps and
    live sliders.
  - **Library**, **Projects** and **About**.
- **Exports:** PNG (2×) and SVG for every chart; CSV for every table; a project JSON; a
  one-click PDF report (material, fit, top solvents, top blends, figures, date, version)
  with embedded Unicode fonts.
- **UX:**
  - Light and dark mode, plus a publication mode (white, larger fonts, no chart chrome).
  - A colour-blind-safe palette (validated), with symbols as secondary encoding.
  - Keyboard navigation, inline validation, and empty states.
  - Installable PWA that works offline.

## 4. Verification

| Check | Result |
|---|---|
| Unit tests (Vitest) | **236 passed** in 12 files |
| Coverage, `src/core` | **98.5 %** statements · 94.5 % branches · 98.4 % functions · 99.4 % lines (target > 90 %) |
| PA11 paper (Jabbari 2019, Tables 1–2) | 20 blends reproduced: composition within 0.5 pp; Ra ≤ published R; health index and ΔP exact |
| Desktop v2.1 golden runs (legacy Python executed unchanged) | 6 searches: same blends in the same order, Ra never worse (Δ < 1e-3); 3 fits: never worse; evaporation path matches to 1e-10 |
| Web finder (L2) geometry | Binaries and ternaries agree to 1e-7; quaternaries never worse (L2 defect documented) |
| OpenHSP Lab (L3) solver | Agrees to 1e-9, with and without bounds |
| Abbott (2013) HSP_Calculations.xlsx sphere example | Perfect fit, with R0 no larger than Abbott's |
| Optimality checks | Never worse than dense grids (24 ternary + 8 quaternary cases); no improving pairwise transfer |
| Playwright smoke test | Load app → fit sample data → 3-D plot visible, against the production build with the strict CSP |
| Accessibility (axe, WCAG 2 A/AA) | 0 violations on all 6 pages, light and dark (also in e2e) |
| CSP | `script-src 'self'` with no `unsafe-eval`; Explore, Fit, Optimize/ternary and the PDF report work under it |
| Performance (Node 24) | ~50k ternary and ~35k quaternary sets/s, exact; 500-point 3-D rendering is smooth (WebGL) |
| Typecheck, lint, format, build | All clean |

## 5. Default solvent database

180 solvents were cross-checked against Accu Dyne (which tabulates Hansen 2007), your
PA11 Table 1, Abbott 2013 (HSPiP) and Stenutz:

| Outcome | Count |
|---|---|
| Confirmed by at least one independent source | 138 |
| Single source, flagged `crossChecked: false` in the data and the UI | 42 |
| Omitted because sources conflicted ("if unsure, omit") | 10: sulfolane, γ-butyrolactone, ethylene carbonate, dimethyl carbonate, diisopropyl ether and five others |
| Corrected to the handbook value | 3: methanol δD 15.1, water δD 15.6, epichlorohydrin |

Where HSPiP revised a value (for example 1,4-dioxane and dichloromethane), the handbook
value is kept and the HSPiP value is quoted in the row's notes. Hazard flags are
indicative. Procedure and rebuild script: [`docs/DATA.md`](docs/DATA.md).

## 6. Open items

1. **GitHub.** The repository still has to be created; see the final message of this
   session. The remote is set to `git@github.com:Mosijabb/hsp-solvent-optimizer.git`.
2. **Verify the solvent values,** especially the 42 single-source rows (Library →
   filter "Not cross-checked"), before publication use.
3. **Fill in the TODO fields in `CITATION.cff`:** ORCID, affiliation, the 2019 volume and
   pages, the release date and the app URL.
4. **Deploy to Vercel** (README → Deploy). Nothing has been deployed.
5. **Possible next steps:**
   - curated R0 values for common polymers, with sources;
   - an audited structure-based predictor behind `predictHSP()`;
   - uncertainty bands on fitted spheres (bootstrap);
   - a faster exact solver for very large 4-component pools.

## 7. How to run

```sh
npm ci && npm run dev        # http://localhost:5173
npm run check                # typecheck, lint, format, unit tests
npx playwright install chromium && npm run test:e2e
npm run build && npm run preview
```
