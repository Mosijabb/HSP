# OpenHSP Lab

A fresh, browser-only React + TypeScript + Vite application for theoretical Hansen solubility parameter screening. The working name is provisional; check naming and trademark availability before public launch. No previous code or employer-owned datasets were used. No deployment has been performed.

## Run locally

Requires Node.js 22.12+ (tested with Node 24.18.0) and npm.

```sh
npm ci
npm run dev
```

Open the printed localhost URL. For release checks:

```sh
npm test
npm run build
npm run preview
```

`dist/` is a static deployment directory. Serve it over HTTP; opening index.html through file:// will not support module workers.

## Workflow

1. Enter target δD, δP, δH in MPa^0.5. Supply R0 only if known and positive. Optionally record grade, sources and experimental context.
2. Edit/add candidate records or import a local CSV. Import replaces the current list. Exclude candidates using their checkboxes. All starting data is fictional.
3. Select singles, singles + binaries, or singles + binaries + ternaries. Specify volume-percent lower/upper bounds in each candidate row. A bound applies only when that candidate belongs to a considered set; it does not require that candidate in every result.
4. Screen. Inspect selected compositions, coordinates, Ra, optional RED and source/hazard notes. Export results CSV, candidate CSV, or a complete JSON project.

Opening a supported JSON project validates its inputs and recalculates results in a new worker. Saved result arrays are archival and never trusted as computed output. Identical inputs and versions reproduce results within numerical tolerance; full precision is retained in JSON and exports. Inputs exist only in tab memory: save before closing or refreshing. Changing inputs clears results and cancels any current search.

## Included and deliberately pending

Implemented: single ranking, bounded binary/ternary convex optimization, all included-set enumeration, progress, hard worker cancellation, exclusions, local CSV/JSON, metadata, provenance, sourced component hazard notes, methods/citations, responsive layout and keyboard focus indicators. Tables and text are the primary result representations; no 3D sphere plot is drawn.

Not implemented: SMILES prediction, experimental predictive uncertainty, evaporation, solvent miscibility inference or mixture hazard classification. PDFs and former repositories were not available. Paper-specific reproduction, real solvent data redistribution review and paper-reported target presets remain pending. No experimental validation is claimed.

Limits: 60 records, 2 MB per input file, 0–1000 MPa^0.5 per coordinate, up to three components, 500 retained distinct compositions. All combinations are considered even when output is truncated. An entirely infeasible search reports zero feasible sets, not a repaired composition. Duplicate IDs, names (trimmed/case-insensitive), or nonblank CAS records are rejected; different substances with identical coordinates are allowed.

## CSV schema

Required headers: `name,delta_D,delta_P,delta_H`.
Optional: `units,cas,source,license,method,temperature,uncertainty,notes,hazards,hazardSource,lower,upper,enabled`.

Absent units default to MPa^0.5; specified units must be `MPa^0.5` or `MPa½`. Bounds in CSV/JSON are fractions (0–1), while the UI displays percent. `enabled` is `true` or `false`. Metadata/uncertainty fields are text, not modeled quantities. Quoted fields support commas, escaped double quotes and newlines. Unknown headers are ignored. See `public/demo.csv` and `DATA_SOURCES.md`.

CSV text that could execute spreadsheet formulas is prefixed with an apostrophe on export. Reimport preserves that literal prefix: use JSON for exact text fidelity. React renders imported strings as text, never HTML. Inputs are size-limited and validated before calculation. There is no analytics, remote font, fetch API, server, database or automatic external transmission. Explicit citation links open external websites only when clicked; hosting providers still receive ordinary page requests.

## Files

- `src/core.ts`: scientific equations, validation, fixed-set solver, complete search.
- `src/worker.ts`: isolated computation/progress; UI cancellation terminates the worker.
- `src/io.ts`: CSV, project serialization and download safeguards.
- `src/main.tsx`, `src/style.css`: interface and accessible text results.
- `tests/core.test.ts`: meaningful synthetic numerical/data checks.
- `METHODS.md`, `DATA_SOURCES.md`, `DEPLOYMENT.md`, `ROADMAP.md`, `VERIFICATION.md`.

## Licensing and publication

`LICENSE` proposes MIT for this new code; review the copyright holder before publishing. Synthetic demonstration data is separately offered under CC0-1.0; no real CAS identifiers or hazard claims are supplied. Imported datasets remain subject to their own licenses. Dependency license metadata is listed in `THIRD_PARTY_NOTICES.md`; retain actual package license notices with redistributed dependencies. Do not publish commercial HSP databases, employer assets or unlicensed source data.

## Related tools and reuse decision

Research checked 2026-10-11 against repository pages:

- [HSPiPy](https://github.com/Gnpd/HSPiPy): MIT Python tooling for fitting/visualizing HSP spheres, with scientific Python dependencies. Worth evaluating for future independent offline validation. Its Python runtime does not meet this release's direct browser-only architecture; data licenses need separate review.
- [SolvPred v2.0](https://github.com/xueannafang/hsp_toolkit_solv_pred_v_2.0): GPL-3.0 solvent-mixture selection tooling. Potential research comparison, but direct code reuse requires GPL-compatible distribution and an audit of its data/methods.

No code or data from either was copied. The small 1–3 component analytical solver implements the explicit brief equations independently, with dense-grid comparisons. This is a feature/license-level review of related tools, not a source-code audit or exhaustive landscape survey.
