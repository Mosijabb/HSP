# HSP Solvent Optimizer: audit report (2026-12-07)

Branch `audit/2026-12-07`, created from `main` at `2ac27c5`. Nothing was pushed or
deployed.

## What it is

A client-side PWA for Hansen solubility parameters (HSP). It covers solvent ranking by
Ra/RED, sphere fitting from solvent tests, exact blend optimisation for 1–4 components,
and target-set (selective) search. All data stays in the browser (IndexedDB), and the
heavy computation runs in a Web Worker. The build history, data provenance and decisions
are in [REPORT.md](REPORT.md), [docs/DECISIONS.md](docs/DECISIONS.md) and
[docs/DATA.md](docs/DATA.md).

**Stack:** Vite 8, React 19, TypeScript 6 (strict), Tailwind 4 with shadcn/ui, Plotly,
Zustand (persisted to localStorage), Dexie (IndexedDB), Papa Parse, jsPDF,
vite-plugin-pwa, Vitest, Playwright with axe.

**Run:**

```sh
npm ci && npm run dev                 # http://localhost:5173
npm run check                         # typecheck, lint, format, unit tests
PW_PORT=5931 npm run test:e2e         # build + preview + Playwright (PW_PORT is optional; default 4173)
```

## Scope of this audit

This was a medium audit with fresh eyes, covering:

- the science and maths;
- validation of untrusted input (CSV, project JSON, localStorage);
- IndexedDB failure modes;
- PWA and offline behaviour;
- accessibility;
- the performance of the worker.

## Science and maths review: correct

| Item | Verdict |
|---|---|
| Ra² = 4ΔδD² + ΔδP² + ΔδH² (`core/hsp.ts`) | Correct. The Ra-scaled view (2δD, δP, δH) is the right isometry. |
| RED = Ra/R0 and its classification | Correct. The borderline band defaults to 1e-9, so RED = 1 counts as borderline. |
| Blend = Σφᵢδᵢ, with φ validated (≥ 0, Σ = 1, no silent renormalisation) | Correct. Mass ↔ volume conversion uses φᵢ = (wᵢ/ρᵢ)/Σ(wⱼ/ρⱼ), which is correct. |
| Desirability fit: optimal R0 for a fixed centre | Correct. L(R0) is convex and piecewise linear, with right derivative (N(R0) − S)/n, so the ⌈S⌉-th smallest Ra is the smallest minimiser. Re-derived independently. |
| Legacy objective (J = #wrong + 0.01·R0) | Matches its documentation. The minimum lies at rMin or at the Ra of a good solvent. |
| Temperature correction | Matches Hansen's dδ/dT forms (−1.25αδD, −0.5αδP, −(1.22e-3 + 0.5α)δH), integrated exponentially. Opt-in and labelled experimental. |
| Blend QP, selective search | Existing tests check them against legacy implementations, dense grids and the paper. I found no defect. Selective search is a documented lattice-plus-pattern-search heuristic, not exact. |

## Findings

| # | Severity | Area | Finding | Status |
|---|---|---|---|---|
| 1 | **Medium** | Persistence / robustness | The `settings.ui` block of a project file was copied into the persisted Zustand store **without validation**. Likewise, the localStorage `merge` trusted whatever was stored. A malformed value (for example `manual.hsp` not being a 3-vector, or `opt.counts` not being an array) crashed Explore in `assertHSP` during render. It was then re-loaded from localStorage on every visit, so the app stayed blank until site data was cleared. There was no error boundary. | **Fixed:** `src/store/sanitize.ts` checks every field and is used by the store merge and by project load. A per-page `ErrorBoundary` offers "Reset view settings". |
| 2 | **Medium** | Data integrity / safety | Library CSV import merges rows by name. A row always overwrote `flags` and `tags`, even when the file had **no flags column**. Re-importing a minimal `name,dD,dP,dH` file therefore silently removed hazard flags such as `cmr-1a-1b` and `reach-svhc`, which the optimizer excludes by default. Such solvents could then appear in recommended blends. | **Fixed:** `mergeImportedSolvents()` keeps the existing flags and tags unless the file has those columns. |
| 3 | Medium | Import validation | Project-file validation only checked ids, names, HSP, `r0 > 0` and `score` range: <ul><li>`flags: "cmr"` (a string), descriptors such as `density: "x"` or `-1`, and `r0: "5"` (a string passes `> 0`) were stored.</li><li>`r0: 1e999` (which becomes Infinity) was stored too.</li><li>`score: "0.5"` (a string) was accepted.</li><li>Pairs without an `id` failed deep inside Dexie.</li><li>A `null` test row threw a raw TypeError.</li></ul> These persist and break pages later. | **Fixed:** each record is type-checked in `parseProject`. |
| 4 | Low | CSV parsing | Score words and header aliases were looked up with `obj[key]`. The score `constructor` or `__proto__` produced a function or object as the score, which breaks IndexedDB and worker structured cloning with a DataCloneError. | **Fixed:** own-property `lookup()`. |
| 5 | Low | CSV validation | Solvent CSV accepted impossible descriptors (density ≤ 0, molar volume 0, negative viscosity, boiling point 9999 °C). The solvent form already enforced ranges. | **Fixed:** shared `DESCRIPTOR_RANGES` (`src/lib/validate.ts`) used by the form, CSV and project validation. |
| 6 | Low | IndexedDB failure modes | Most writes (save solvent, favourite, delete, save project, replace workspace) had no `catch`. A quota error or blocked storage failed silently as an unhandled rejection. "Replace workspace" gave no feedback on failure. | **Fixed:** a global `unhandledrejection` toast, plus explicit error toasts for project save and load. The restore is a single Dexie transaction, so a failed load leaves the workspace unchanged. Startup failure ("storage unavailable") was already handled. |
| 7 | Low | UX | Every CSV warning became its own toast (a 10 000-row file of duplicates meant 10 000 toasts). | **Fixed:** at most 20 warnings, plus a summary line. |
| 8 | Info | Tooling | The Playwright port was hard-coded to 4173. | **Fixed:** `PW_PORT` env override. |
| 9 | Info | Docs | REPORT.md named the old path `/home/mosi/HSP`. | **Fixed.** |
| 10 | Low | Data | A by-name CSV update of a default solvent keeps `crossChecked: true` even though its values changed. `modified: true` is set and shown, so this is not misleading, but the "cross-checked" badge then refers to the original values. | Open (cosmetic) |
| 11 | Low | Performance | 4-component searches over a large pool are slow: C(180, 4) ≈ 42 M sets, about 20 min at the measured ~35 k sets/s. The UI shows an estimate, turns red above 3 M sets, and the job can be cancelled (the worker is terminated). Memory is bounded (top-N pruning). | Open (by design). A faster exact 4-component solver is listed in REPORT.md. |
| 12 | Info | PWA | The precache has 33 entries: the app shell, Plotly, the worker, the PDF fonts and the icons. Five icon/licence entries are listed twice, through `includeAssets` and the glob, with identical revisions, so this is harmless. Updates use a prompt (`registerType: 'prompt'`). The CSP has no `unsafe-eval`. | OK |
| 13 | Info | Accessibility | axe reports 0 WCAG 2 A/AA violations on all 6 pages (e2e). | OK |
| 14 | Info | Number parsing | `"1,5"` is read as 1.5, the decimal comma. A thousands separator such as `"1,234"` would be read as 1.234. This is rare for HSP data and documented here. | Open (accepted) |

## Changes this pass

New commit `e502b81` ("Harden untrusted input…"):

- `src/lib/validate.ts` (new): shared descriptor ranges and type guards (`isHSP`,
  `isTestRow`, `isStringArray`, …), plus an own-property `lookup`.
- `src/store/sanitize.ts` (new): field-by-field sanitiser for UI state and optimizer
  settings.
- `src/store/app.ts`: the persisted-state merge now goes through
  `mergePersistedUi` (sanitised).
- `src/lib/csv.ts`: safe lookups, descriptor ranges, warning cap, a `columns` field in
  the result, and `mergeImportedSolvents()`.
- `src/lib/project.ts`: full per-record validation.
- `src/pages/ProjectsPage.tsx`: the `ui` block is sanitised, and save and load errors
  are reported.
- `src/pages/LibraryPage.tsx`: uses `mergeImportedSolvents`.
- `src/components/ErrorBoundary.tsx` (new), wired per page in `src/App.tsx`, with a
  global rejection toast.
- `src/components/SolventForm.tsx`: ranges come from the shared table, with no
  behaviour change.
- Tests: `src/lib/hardening.test.ts` (18 new unit tests) and
  `e2e/robustness.spec.ts`, which loads the app with corrupt localStorage.
- `playwright.config.ts`: `PW_PORT`.

## Verification

| Command | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass (0 problems) |
| `npm run format:check` | pass |
| `npm test` | **254 passed / 13 files**, up from 236/12 before this pass |
| `npm run test:coverage` (src/core) | 98.52 % statements · 94.53 % branches · 98.42 % functions · 99.44 % lines |
| `npm run build` | pass (PWA: 33 precache entries) |
| `PW_PORT=5931 npx playwright test` | **8 passed**: smoke, axe on 6 pages, new robustness spec. The server on 5931 was stopped afterwards. |

## Next-step plan

1. Create the GitHub repo and push `main`, then this branch, for review. I did not push.
2. Verify the 42 single-source solvent rows before using the app for publication.
3. Fill in the TODO fields in `CITATION.cff` and deploy to Vercel (see README).
4. Optional: reset `crossChecked` on a by-name update, a bootstrap uncertainty band for
   fitted spheres, and a faster exact 4-component solver.

## To-do checklist

- [ ] Review and merge `audit/2026-12-07` into `main`.
- [ ] Create `Mosijabb/hsp-solvent-optimizer` on GitHub and push (the remote is already set).
- [ ] Verify the 42 `crossChecked: false` solvent rows (Library → "Not cross-checked").
- [ ] Fill in `CITATION.cff` (ORCID, affiliation, 2019 volume and pages, release date, URL).
- [ ] Deploy to Vercel. Afterwards, check the CSP headers, offline reload and the PWA install.
- [ ] (Low) Clear or recompute `crossChecked` when CSV import changes a default row's values.
- [ ] (Optional) Deduplicate `includeAssets` against the workbox glob in `vite.config.ts`.
- [ ] (Optional) Curated polymer R0 values, bootstrap fit uncertainty, and a faster 4-component solver.
