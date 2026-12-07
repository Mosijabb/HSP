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
| **Explore** | Pick a material or enter a sphere. Shows: <br>• summary tiles: solvents inside the sphere, best match, target centre, R0 <br>• a 3-D Hansen space at the top of the page: the shaded solubility sphere (a true sphere on Ra-scaled 2δD axes, the exact ellipsoid on plain axes) with its shadow on each wall, the solvents as shaded points with floor shadows, drag to rotate (with momentum), scroll or pinch to zoom, view presets (oblique, δD–δP, δD–δH, δP–δH), a slow spin and full screen. It frames the sphere and the bulk of the solvents; "Show all" brings in the few distant ones such as water. Drawn as SVG, so it works in every browser without WebGL and exports as vector graphics <br>• three equal-aspect 2-D projections <br>• a RED bar chart <br>• a sortable, filterable ranking table <br>Hover and selection are linked across all views. Compare mode overlays 2–3 material spheres and classifies solvents as A only, B only, both or neither. |
| **Fit** | Enter or import test results (solvent + score 0–1). The sphere is fitted in a Web Worker, using either the HSPiP-style desirability (DATA FIT, the default) or the legacy v2.1 objective. Diagnostics: misclassified solvents, the fitted sphere against the data, a convergence trace. Save the result as a material. |
| **Optimize** | Single solvents and 2–4 component blends from a candidate pool. <br>• Constraints: boiling-point range, flag exclusions (CMR, SVHC, …), min/max fraction, ΔP, RED, cost weight, immiscible pairs, experimental temperature correction. <br>• Every set is solved exactly. Results list compliance flags and export to CSV. <br>• Blend explorer: sliders that move the blend live in 3-D, a ternary RED heatmap with the RED = 1 contour, a binary RED-vs-fraction curve, and an experimental evaporation path. <br>• Target-set mode: dissolve A but not B. |
| **Library** | CRUD for solvents (tags, favourites, flags, optional descriptors) and materials; CSV import/export with templates; reset to defaults; an immiscible-pair list. |
| **Projects** | Save and load the workspace in the browser or as a single `.hsp.json` file. One-click PDF report. |
| **About** | Formulas, references, version, how to cite (BibTeX). |

All charts follow light and dark mode and have hover tooltips. They export as PNG (2×) or
SVG. A **publication mode** switches to a white background, larger fonts and no chart
chrome. The palette is colour-blind safe (validated with the dataviz palette checker), and
classes are also encoded by marker symbol.

## Science

The core is pure TypeScript in [`src/core`](src/core): 236 tests in total, with 98.6 %
statement coverage of `src/core`. Units are MPa½ throughout.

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

Requires Node.js ≥ 22.12 (developed with Node 24).

```sh
npm ci
npm run dev          # http://localhost:5173
```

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
