# Audit of the existing HSP Solvent Optimizer (step 1)

Date: 2026-12-07. Archived copies of every version, and where each came from, are in
[`/legacy`](../legacy/README.md).

## 1. What exists

There are four versions, which this audit calls "lineages". Each one re-implemented the
previous one; none shares code with another.

| # | Version | Language / UI | Date | Status |
|---|---|---|---|---|
| L0 | Original program from the two papers | VB.NET + Microsoft Solver Foundation | 2018–2019 | Only the code excerpt printed in the 2018 paper survives; the source and the 234-solvent DB are not on this machine |
| L1 | HSP Solvent Optimizer Pro v2.1 (`hsp_app_v2.py`) — the "desktop version" | Python 3, Tkinter, matplotlib, SciPy | 2026-04 | Runs (verified headless with SciPy 1.18). **Crashes on its own default PA66 run with 2 components** (see §5) |
| L2 | Hansen Solvent Finder (`index.html` + `predict.html`) — the "browser version" | Single-file HTML/vanilla JS, canvas plot | 2026-08 | Static and dependency-free; `predict.html` loads RDKit-WASM from a CDN |
| L3 | OpenHSP Lab 1.0.0 | React 19 + TS + Vite + Web Worker | 2026-10 | A clean-room rewrite (its README says the earlier code was not available); exact bounded solver; tested |

## 2. Shared science (all four agree)

All values are in MPa½. The vector order is (δD, δP, δH).

| Quantity | Formula | L0 | L1 | L2 | L3 |
|---|---|---|---|---|---|
| Hansen distance | Ra² = 4(δD₁−δD₂)² + (δP₁−δP₂)² + (δH₁−δH₂)² | ✓ | ✓ `_ra_sq` | ✓ via scaled space (2δD, δP, δH) | ✓ `distance` |
| Blend HSP | δ_mix,k = Σ φᵢ δᵢ,k (volume fractions, Σφ = 1, φ ≥ 0) | ✓ | ✓ `_blend_hsp` | ✓ `blendStats` | ✓ `mixture` |
| RED | Ra / R₀ | ✓ | ✓ | ✓ | ✓ (only if R₀ is given) |
| Per-set optimum | min Ra²(φ) subject to Σφ = 1 and bounds: a convex QP | MSF solver ("Simplex") | SLSQP, 5 random Dirichlet starts | exact closest point on a segment, triangle or tetrahedron | exact bounded active-set (faces plus interior) |

These match spec §3.1–3.3 exactly. The per-set optimization problem is the same in all
four versions; only how accurately it is solved differs. The new core solves it exactly,
so it reproduces every legacy result to within that solver's own accuracy (see §6).

## 3. Lineage details

### L0 — VB.NET (papers)
- **Inputs:** target (FD, FP, FH), Rlimite (the highest Ra accepted; 0.2 in both papers),
  MaximumPercentageOfComponent (upper bound on each φ), and a ΔP limit (8 in the PA11 paper).
- **Database:** 234 solvents with δD, δP, δH, CAS and NFPA health index (sources: ASTM STP1133,
  Hansen, Mark, Barton). Not available.
- **Enumeration:** as printed, the loops screen only the sets {i, j, j+1, j+2}, {i, j, j+1}
  and {i, j} in database row order. For N = 234 that is 26,796 + 27,028 + 27,261 = **81,085
  sets, exactly the count both papers report**. A full search would need
  C(234,2) + C(234,3) + C(234,4) ≈ 1.24 × 10⁸ sets, so the original covered a subset that
  depended on row order.
- **Outputs:** a list view of R (= Ra), φ₁…φ₄ (%), Health (φ-weighted NFPA health), the blend
  HSP, and ΔP (max δP − min δP of the components). Sorted by ΔP, then R, then health.
- **Published-table issue:** in the PA66 table (2018, Table 1), several "max & min δP" entries
  name solvents that are not in that blend. Examples: #8 lists "dCEthylene … Amyl acetate"
  for a 3-Chloro-1-propanol/Amyl acetate/Bromoform blend; #16 lists "butyl lactate"; #20
  lists "Methyl salicylate". This points to an index bug in the ΔP labelling. The ΔP
  *values* in the PA11 table are correct (see §6).

### L1 — Python desktop v2.1 (`legacy/desktop-python/hsp_app_v2.py`)
- **Inputs (GUI defaults):**
  - target: a polymer from the database, or custom δD/δP/δH/R₀. The default is PA66: 18.5, 5.1, 12.2, R₀ 6.5.
  - number of components: exactly 2, 3 or 4 (default 3)
  - temperature: 25 °C
  - max ΔP: 5.0
  - max NFPA health: 2 (per solvent)
  - max GHS hazard: 2 (per solvent)
  - max results: 30
  - an exclusion list and a sort key (ΔP / RA / RED / Green)
- **Database:** `hsp_database.xlsx`, built by `build_database.py`, with three sheets:
  - `Solvents`: 105 rows. Columns: name, CAS, δD, δP, δH, NFPA health, bp °C, viscosity mPa·s,
    evaporation rate (n-BuAc = 1), GHS 0–3, MW, MV, notes.
  - `Polymers`: 46 rows. Columns: name, δD, δP, δH, R₀, note. 16 rows are marked "estimated".
  - `Immiscible_Pairs`: 24 pairs.

  The values were assembled by an AI assistant from memory of Hansen (2007), Barton and
  others. No row-level citations were kept.
- **`find_solvents` (the optimizer), in order:**
  1. Filter the pool by NFPA ≤ max, GHS ≤ max, and not excluded.
  2. If T ≠ 25 °C, temperature-correct every solvent (see the next bullet).
  3. Enumerate **all** C(pool, k) sets.
  4. Skip sets with ΔP > max, or that contain a listed immiscible pair.
  5. Solve each remaining set with SLSQP.
  6. **Keep only blends with Ra ≤ R₀.**
  7. Compute RED, ΔP, green score and blend viscosity.
  8. Sort by (ΔP, Ra, green score) and truncate to max results.
- **Temperature correction:**
  δD·exp(−1.25αΔT), δP·exp(−0.5αΔT), δH·exp(−(1.22×10⁻³ + 0.5α)ΔT), with α = 10⁻³ K⁻¹
  fixed for every solvent. This is an integrated form of Hansen's dδ/dT relations, but it
  uses one α for all solvents.
- **Green score:** Σ φᵢ·(NFPAᵢ + GHSᵢ + max(0, bpᵢ − 200)/100), where a missing bp counts as 25 °C.
  Lower is "greener".
- **Blend viscosity:** exp(Σ φᵢ ln ηᵢ / Σ φᵢ), taken over the components that have a viscosity.
- **Quality labels (by RED):** < 0.4 Excellent, < 0.6 Good, < 0.85 OK, otherwise Borderline.
- **Sphere fitter (`fit_hsp_sphere`):**
  - Labels are binary (soluble yes/no).
  - Objective: (number misclassified) + 0.01·R₀, where "inside" means Ra ≤ R₀.
  - Optimizer: SciPy `differential_evolution` over δD 10–30, δP 0–20, δH 0–25, R₀ 1–15,
    with seed 42, maxiter 400 and polish.
  - Returns the centre, R₀ and accuracy (%). It needs at least 4 tests.
- **Evaporation path:** φᵢ(t) ∝ φᵢ⁰·exp(−12·Eᵢ·t) for t ∈ [0, 1] in 60 steps, where Eᵢ is the
  relative evaporation rate. It plots the blend HSP drifting in the δD–δP plane and Ra(t)
  against R₀.
- **Charts (matplotlib):**
  - a 3D scatter with a wireframe ellipsoid (semi-axis R₀/2 on δD, which correctly reflects the factor 4)
  - three 2D projections with matching ellipses
  - a RED bar chart coloured by green score
  - the evaporation drift plot
  - the 3D plot of the fitted sphere
- **Outputs:** a results table, a detail pane and an Excel export (rank, RA, RED, ΔP, Green,
  Visc, blend HSP, and up to 4 components with their vol%).

### L2 — Hansen Solvent Finder (`legacy/web-hansen-solvent-finder/`)
- **Inputs (defaults):**
  - target: PA11 (17.0, 4.4, 10.6), with 16 polymer presets
  - R₀: 5.0
  - k: "up to" 2, 3 or 4 (default 3)
  - max Ra: 0.20
  - max ΔP: 4.0
  - max health index: 2.0
  - min fraction: 3 %
  - an option for "CHEM21-preferred only"
- **Database:** a built-in array of 101 rows (name, CAS, δD, δP, δH, MV, NFPA health, green
  flag): 29 PA11-paper solvents, 37 from the PA66 paper, 27 common solvents and 8
  "green" solvents. It can be replaced by uploading a CSV or JSON file.
- **Algorithm:** works in scaled space s = (2δD, δP, δH), where Ra is plain Euclidean
  distance. Finds the closest point on a segment (pairs), a triangle (triples, using an
  Ericson-style region test) or a tetrahedron (barycentric coordinates via Cramer's rule,
  falling back to the closest face).
- **Search quirks:**
  - With k = 4, quads are seeded from the best 2,500 triangles (those with Ra ≤ 4·max Ra),
    so the quad search is **heuristic, not exhaustive**.
  - **With k = 4, triples are not reported at all** (only pairs and quads).
  - "Min fraction" *rejects* any blend with a component below it rather than constraining
    the optimum.
  - A solvent is excluded when its NFPA health > ceil(max health index).
  - Results are de-duplicated by solvent set and sorted by Ra.
- **Outputs:** a ranked table (Ra, RED, composition, ΔP, health index, % green) and a δP–δH
  canvas plot showing the blend hull.
- **`predict.html`:** predicts HSP from SMILES using RDKit-WASM and Hoftyzer–Van Krevelen
  group contributions refitted by ridge regression, with a 5-fold CV parity plot and Monte
  Carlo propagation of the CV residuals into a "dissolution probability". This is out of
  scope for the new app (spec §10); it is replaced by a `predictHSP()` stub.

### L3 — OpenHSP Lab 1.0.0 (`legacy/web-openhsp-lab/`)
- **Inputs:** target δD/δP/δH, optional R₀, a candidate list (≤ 60 rows) with per-solvent
  lower and upper bounds, and max components 1, 2 or 3.
- **Algorithm (`bounded-active-set-1`):**
  - Enumerates all sets of 1–3 components.
  - For each set, solves the convex QP exactly: it checks every face with one component
    held at a bound, plus the interior stationary point.
  - Feasibility tolerance is 1e-10.
  - De-duplicates results and keeps at most 500.
- **I/O:** CSV (with formula-injection guard) and a versioned JSON project. It has no charts
  and no fitting.
- **Tests:** 20 Vitest cases, including dense-grid comparisons.

## 4. Data formats found

| Format | Used by | Columns / shape |
|---|---|---|
| `hsp_database.xlsx` | L1 | Solvents / Polymers / Immiscible_Pairs sheets (§3 L1) |
| CSV `name,cas,dD,dP,dH,molar_volume,nfpa_health,green` | L2 | Positional; parsed with a naive `split(",")` (no quoting) |
| CSV `name,delta_D,delta_P,delta_H,units,cas,source,license,…,lower,upper,enabled` | L3 | Header-based, RFC 4180 quoting |
| JSON project `format: "openhsp-project"` | L3 | Inputs, results, app and algorithm versions |
| Excel results export | L1 | rank, RA, RED, ΔP, Green, Visc, blend HSP, Comp/Vol% × 4 |

## 5. Defects and risks found during the audit

1. **L1 crash.** The default run (PA66, 2 components) raises `ZeroDivisionError` in `_visc`.
   The optimum for Benzoic acid + Bromoform is φ = (1, 0), and Benzoic acid has no
   viscosity, so the weight sum is 0. One bad set aborts the whole run.
2. **L1 data.**
   - "Diacetone alcohol" appears twice.
   - Benzoic acid, naphthalene, biphenyl and resorcinol are solids at room temperature but are
     treated as solvents.
   - 16 of the 46 polymers are "estimated".
   - Rows have no citations.
3. **L1 and L2 databases disagree.** Of the solvents in both (matched by CAS), 10 differ.
   Examples: aniline (19.4, 5.1, 10.2) vs (20.1, 5.8, 11.2); dibutyl sebacate (14.5, 4.5, 4.9)
   vs (16.7, 4.5, 4.1); lactic acid (16.0, 8.3, 25.0) vs (17.0, 8.3, 28.4); methanol δD 15.1
   vs 14.7; 1-decanol δP 2.7 vs 3.6. **Neither legacy DB can be trusted as a source**, so
   the new default database is curated afresh (see `docs/DECISIONS.md`).
4. **L0 enumeration covers only index-adjacent sets** (§3 L0). This is not reproduced:
   searching every subset is what the papers intended.
5. **L2:** the k = 4 search is heuristic and omits triples; "min fraction" rejects instead of
   constraining (§3 L2).
6. **L1 SLSQP** is approximate (5 random starts and a `success` check). The exact solver
   in L2, L3 and the new core never does worse.
7. **L1 fitter.** Its objective is a step function (a count of misclassified solvents). It
   cannot rank fits that misclassify the same number, apart from the 0.01·R₀ tie-break, and
   it uses binary labels only.
8. **Mixture hazard scores.** L0, L1 and L2 report a φ-weighted NFPA "health index", and L1
   also a "green score". Averaging an ordinal hazard scale has no toxicological basis. The
   user's earlier OpenHSP brief said not to do this, and L3 removed it.
9. **L2 four-component geometry is wrong (found in step 3).** `baryTetra` applies
   Cramer's rule to the transposed system: it solves M·c = r where Mᵀ·c = r is needed. So
   its "target inside the tetrahedron" test and its weights are unreliable. In a
   randomized comparison, 20 of 1,000 four-component sets gave a worse blend than the
   true optimum, by up to 1.7 MPa½. Binaries and ternaries are exact.
10. **L1 fit display (found in step 3).** v2.1 computes accuracy at the unrounded optimum
    but returns δD/δP/δH/R₀ rounded to 2 decimals. Its objective puts R₀ just above a
    boundary solvent, so in the three golden cases the displayed sphere misclassifies 3–4
    of 30 solvents while the label says "Accuracy = 100 %".
11. **L1 degenerate sets.** Because of the duplicated "Diacetone alcohol" row, sets
    containing both copies have non-unique optimal compositions. Any split between the
    two rows gives the same Ra.

## 6. Reference cases verified during the audit

These become the regression tests in step 3. The PA11 checks below were run during this
audit on the paper's own inputs. The L1 golden outputs will be generated in step 3 by
running the legacy functions unchanged (`scripts/legacy/`).

- **PA11 paper (L0), Jabbari et al. 2019, Tables 1 and 2.**
  - Target (17.0, 4.4, 10.6). 20 of the 25 published ternary blends use only solvents whose
    HSPs appear in Table 1.
  - For all 20, an exact QP on the Table 1 values gives:
    - Ra ≤ the published R, allowing for its 3-decimal rounding (the original solver stopped
      0–0.003 short of the true optimum);
    - every fraction within 0.45 percentage points of the published value (median ≈ 0.06);
    - the **health index and ΔP exactly equal to the published values** (φ-weighted NFPA,
      and max − min δP).
- **L1 desktop** golden outputs (step 3):
  - `find_solvents` for several targets and settings;
  - `fit_hsp_sphere` on labelled sets.
- **L2 web:** the closest-point geometry for segments, triangles and tetrahedra (must agree
  with the exact solver to 1e-9).
- **L3:** the 20 OpenHSP Lab tests (known optima, bounds, degeneracy, dense grid).

### Reproduction status (step 3, `npm test`)

| Lineage | Test file | Cases | Result |
|---|---|---|---|
| L0 (PA11 paper) | `src/core/reference.test.ts` | 20 ternary blends | Composition within 0.5 pp; Ra ≤ published R; health index and ΔP exact |
| L1 `find_solvents` | `src/core/legacy.test.ts` | 6 searches (2- and 3-component; temperature correction; exclusions; ΔP, NFPA and GHS filters) | Same blends in the same order; Ra never worse (Δ < 1e-3); ΔP exact |
| L1 `fit_hsp_sphere` | `src/core/legacy.test.ts` | 3 labelled sets | Legacy objective never worse; accuracy ≥ v2.1 |
| L1 evaporation path | `src/core/legacy.test.ts` | 60-step path | Matches to 1e-10 |
| L2 geometry | `src/core/qp.test.ts` | 60 random sets | 2–3 components agree to 1e-7; 4 components never worse (see §5.9) |
| L3 solver | `src/core/qp.test.ts` | 60 random sets, with and without bounds | Agrees to 1e-9 |

## 7. Conflicts with the new spec (§3) that need a decision

1. **Sphere fitting objective.** L1 minimizes misclassifications + 0.01·R₀ (binary labels).
   The spec asks for the HSPiP-style geometric-mean desirability with graded scores.
2. **Blend ranking.** L0 and L1 rank by ΔP, then Ra, then health or green; L1 also *drops*
   blends with Ra > R₀. The spec ranks by Ra or RED. L2 and L3 already rank by Ra.
3. **Mixture hazard index.** L0, L1 and L2 report a φ-weighted NFPA health index (L1 also a
   green score). The spec asks only for exclusion flags and a compliance flag list.
4. **Legacy-only features not in the spec:** the temperature correction of HSPs, the
   evaporation-path simulation, and the immiscible-pair filter.

The decisions taken are recorded in `docs/DECISIONS.md`.
