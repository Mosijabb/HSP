# HSP Solvent Optimizer

A client-side web app for **Hansen solubility parameter (HSP)** work:

- 3-D Hansen space and linked 2-D projections
- sphere fitting from solvent tests
- exact 2–4 component blend optimization under constraints
- "dissolve A, not B" target-set searches
- publication-quality figures and a one-click PDF report

There is no backend and no login. Everything runs in the browser, and data stays in
IndexedDB and in files you export. It installs as a PWA and works offline.

> ⚠ **Values in the default solvent database must be verified against the primary
> source before publication use.** See [`docs/DATA.md`](docs/DATA.md).

## Status and next steps

**Status (2026-12-08):** Ready to ship; not yet ready for publication use — v3.0.0 is
feature-complete, all 261 unit tests pass, and `main` is on GitHub (`Mosijabb/hsp`) for a
static Vercel deploy. The live URL is not recorded in the repo, and 42 solvent rows in the
default database are single-source and not yet cross-checked.

**Next steps**, in order:
1. Confirm the Vercel production deploy, then check the CSP headers, an offline reload and
   the PWA install on the live site (owner).
2. Verify the 42 single-source solvent rows (Library → filter "Not cross-checked") against
   the primary sources before any publication use (owner; procedure in
   [`docs/DATA.md`](docs/DATA.md)).
3. Fill in the TODO fields in [`CITATION.cff`](CITATION.cff): ORCID, affiliation, the 2019
   paper's volume, issue and pages, release date, app URL, and the repository URL, which
   still points at `hsp-solvent-optimizer` (owner).
4. Clear or recompute `crossChecked` when a CSV import changes a default row's values
   (low priority, cosmetic).
5. Optional: curated polymer R0 values, bootstrap uncertainty for fitted spheres, and a
   faster exact 4-component solver.

Details: [AUDIT_REPORT.md](AUDIT_REPORT.md) · [REPORT.md](REPORT.md) (build report, open
items in section 6)

## Screenshots

| Explore (3-D Hansen space) | Explore, dark mode (3-D Hansen space) |
|---|---|
| ![Explore](docs/screenshots/explore-light.png) | ![Explore dark](docs/screenshots/explore-dark.png) |
| **Fit** (fitted sphere, convergence) | **Optimize** (blend explorer, ternary RED map) |
| ![Fit](docs/screenshots/fit.png) | ![Optimize](docs/screenshots/optimize.png) |
| **Library** | |
| ![Library](docs/screenshots/library.png) | |

Regenerate the screenshots with `npm run dev`, then `node scripts/screenshots.mjs http://localhost:5173`.

## Features

| Page | What it does |
|---|---|
| **Explore** | A one-screen Hansen-space workbench in the style of HSPiP's sphere view. <br>• Sphere readout bar: choose a material or type δD, δP, δH and R0; solvents inside, best match, compare, view options, PDF report <br>• Solvent list (left): every solvent by RED with δD, δP, δH, a rule at the sphere boundary (RED = 1), and the selected solvent's details underneath <br>• 3-D Hansen space (centre): the shaded solubility sphere (a true sphere on Ra-scaled 2δD axes, the exact ellipsoid on plain axes) with its shadow on each wall, drag to rotate (with momentum), scroll or pinch to zoom, view presets, a slow spin and full screen. "Show all" brings in distant solvents such as water. Drawn as SVG, so it works without WebGL and exports as vector graphics <br>• Three planes (right): δP × δH, δD × δH and δD × δP on equal-aspect graph paper. Each plane is a wall of the 3-D box: hovering it lights that wall in the 3-D scene, and its "face" button turns the camera onto it. Hovering a solvent draws read-off cross-hairs in every plane <br>• Below: a RED bar chart and a sortable, filterable ranking table <br>Hover and selection are linked across all views. Compare mode overlays 2–3 material spheres and classifies solvents as A only, B only, both or neither. |
| **Fit** | Enter or import test results (solvent + score 0–1). The sphere is fitted in a Web Worker and shown in the same 3-D + three-plane view, using either the HSPiP-style desirability (DATA FIT, the default) or the legacy v2.1 objective. Diagnostics: misclassified solvents, the fitted sphere against the data, a convergence trace. Save the result as a material. |
| **Optimize** | Single solvents and 2–4 component blends from a candidate pool. <br>• Constraints: boiling-point range, flag exclusions (CMR, SVHC, …), min/max fraction, ΔP, RED, cost weight, immiscible pairs, experimental temperature correction. <br>• Every set is solved exactly. Results list compliance flags and export to CSV. <br>• Blend explorer: sliders that move the blend live in 3-D, a ternary RED heatmap with the RED = 1 contour, a binary RED-vs-fraction curve, and an experimental evaporation path. <br>• Target-set mode: dissolve A but not B. |
| **Library** | CRUD for solvents (tags, favourites, flags, optional descriptors) and materials; CSV import/export with templates; reset to defaults; an immiscible-pair list. |
| **Projects** | Save and load the workspace in the browser or as a single `.hsp.json` file. One-click PDF report. |
| **About** | Formulas, references, version, how to cite (BibTeX). |

All charts follow light and dark mode and have hover tooltips. They export as PNG (2×) or
SVG. A **publication mode** switches to a white background, larger fonts and no chart
chrome. The palette is colour-blind safe (validated with the dataviz palette checker), and
classes are also encoded by marker symbol.

## Science

The core is pure TypeScript in [`src/core`](src/core): 261 unit tests in total (209 of
them on the core), with 98.5 % statement coverage of `src/core`. Units are MPa½ throughout.

```
Ra² = 4(δD₁−δD₂)² + (δP₁−δP₂)² + (δH₁−δH₂)²        RED = Ra / R0
δ_mix = Σ φᵢ δᵢ  (volume fractions)
```

- **Blends.** The optimum for each solvent set is a convex QP, solved exactly by face
  enumeration with KKT early stopping. It reproduces the PA11 paper (Jabbari et al. 2019,
  20 blends), desktop v2.1 (golden runs of the original Python), the earlier web finder
  and OpenHSP Lab.
- **Fitting.** The desirability DATA FIT is (Π Aᵢ)^(1/n), matching HSPiPy and Hansen's
  SPHERE program. R0 is found exactly for any centre, and the centre is found by seeded
  differential evolution followed by Nelder–Mead, so results are reproducible.
- **Decisions.** Every scientific choice is in [`docs/DECISIONS.md`](docs/DECISIONS.md).
  The audit of the earlier desktop and browser versions is in
  [`docs/EXISTING_APP.md`](docs/EXISTING_APP.md); those versions are archived in
  [`legacy/`](legacy/README.md).

## Setup

Full setup from a fresh clone, including services and deploy: [SETUP.md](SETUP.md)

Requires Node.js ≥ 22.12 (developed with Node 24). There is no backend, database or
environment variable to set up.

```sh
npm ci
npm run dev          # http://localhost:5173
npm run check        # typecheck, lint, format check, unit tests
npm run build        # production build in dist/
```

For the e2e tests, run `npx playwright install chromium` once. `npm run test:e2e` builds
the app and serves it with `vite preview` on port 4173; set `PW_PORT` if that port is
taken.

### Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Type-check and production build (`dist/`, including the service worker) |
| `npm run preview` | Serve `dist/` with the production security headers |
| `npm test` / `npm run test:coverage` | Vitest unit tests (coverage gate on `src/core`) |
| `npm run test:e2e` | Playwright smoke test: load the app, fit the sample data, see the 3-D plot (`npx playwright install chromium` first) |
| `npm run lint` / `npm run format` | ESLint / Prettier |
| `npm run check` | typecheck + lint + format check + tests |

Legacy reproduction data can be regenerated (needs Python with numpy, scipy and openpyxl):
`python scripts/legacy/generate_golden.py`. The default solvent table can be rebuilt with
`python scripts/data/build_solvents.py <cache>`; see `docs/DATA.md`.

## Deploy (Vercel, static)

The app is a static Vite build. `vercel.json` sets the framework, the build output and the
security headers: a strict CSP with no inline scripts and no `eval`, `nosniff`, a
referrer policy and long-term caching of hashed assets.

1. Push the repository to GitHub.
2. In Vercel, choose **Add New → Project**, import the repository and keep the detected
   settings (Framework *Vite*, build `npm run build`, output `dist`).
3. Deploy. Or from the CLI: `npm i -g vercel && vercel` (preview) and `vercel --prod`.

Routing uses the URL hash (`#/explore`), so no rewrite rules are needed and offline PWA
navigation works. Any static host can serve `dist/`.

## Project layout

```
src/core/       scientific core (pure TS, fully tested)
src/charts/     3-D Hansen scene (SVG), Plotly 2-D charts, geometry, palette
src/components/ UI building blocks (shadcn/ui under components/ui)
src/pages/      Explore, Fit, Optimize, Library, Projects, About
src/workers/    compute worker (fit / blend / target-set searches)
src/report/     PDF report (jsPDF + embedded DejaVu Sans)
src/lib/        IndexedDB (Dexie), CSV, projects, routing, theme
src/data/       default solvent database (solvents.json)
legacy/         archived earlier versions (read-only)
docs/           audit, decisions, data provenance, screenshots
scripts/        legacy golden-data generator, data build, screenshots
e2e/            Playwright smoke test
```

## Extension point

`predictHSP(smiles)` in `src/core/predict.ts` is a stub that throws "not implemented".
Structure-based prediction is out of scope for now (docs/DECISIONS.md D12).

## How to cite

See [`CITATION.cff`](CITATION.cff) and the About page. Please cite the method papers and
the software version.

## Licence

The code is MIT (see `LICENSE`). The bundled DejaVu fonts are under the Bitstream Vera
licence (`public/fonts/LICENSE-DejaVu.txt`). Solvent data: see `docs/DATA.md`.
