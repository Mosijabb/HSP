# Decision log

Scientific and engineering decisions, recorded as they are made. **[User]** marks a
decision the user made in answer to a question (2026-12-07). Every other decision was
taken by the developer and can be revisited.

## Scientific

### D1. Sphere-fitting objective [User]
The default is the Hansen/HSPiP desirability fit:

- For each solvent *i*: Aᵢ = 1 if it is classified correctly.
- A good solvent outside the sphere: Aᵢ = exp(−(Ra − R₀)).
- A bad solvent inside the sphere: Aᵢ = exp(−(R₀ − Ra)).
- DATAFIT = (Π Aᵢ)^(1/n), which is maximized.
- When several fits are equally good, the smallest R₀ is chosen.

This matches HSPiPy 1.1.8 (`hspipy/core/utils.py`, MIT), which mirrors Hansen's SPHERE
program (Hansen 2007, ch. 1). The legacy v2.1 objective (misclassified count + 0.01·R₀,
binary labels, "inside" meaning Ra ≤ R₀) can be selected to reproduce old fits.

### D2. Graded scores in the desirability fit
The spec allows scores between 0 and 1; HSPiPy turns them into 0/1. Here a score s ∈ [0, 1]
is used as an exponent weight: Aᵢ = A_good^s · A_bad^(1−s). Written out:

log Aᵢ = −s·max(0, Ra − R₀) − (1 − s)·max(0, R₀ − Ra)

This gives exactly the standard function at s = 0 and s = 1. An intermediate score (for
example 0.5, "partial or swelling") pulls that solvent toward the sphere surface. In
legacy-objective mode, s ≥ 0.5 counts as good.

### D3. Exact R₀ for a fixed centre (fitting)
For a fixed centre, log DATAFIT(R₀) is concave and piecewise linear in R₀. Its slope is
(Σ over solvents with Ra > R₀ of sᵢ − Σ over solvents with Ra < R₀ of (1 − sᵢ)) / n, which
never increases as R₀ grows. So the best R₀ is found exactly from the sorted distances.
The global search (seeded differential evolution, then a Nelder–Mead polish) therefore only
has to cover the 3D centre. The legacy objective's R₀ is also found exactly, by checking
its breakpoints. The fit is deterministic (seeded PRNG).

### D4. Blend ranking [User]
- Blends are ranked by Ra (equivalently RED), smallest first.
- ΔP (max δP − min δP of the components; the papers' miscibility heuristic) is shown as a
  column, with an optional max-ΔP filter.
- A "legacy order" sort (ΔP → Ra → health index) reproduces the papers and v2.1.
- Blends with Ra > R₀ are *not* discarded by default. An optional max-Ra / max-RED filter
  reproduces the legacy behaviour.

### D5. Legacy health index [User]
The φ-weighted NFPA health index (Σφᵢ·NFPAᵢ) and v2.1's green score are computed in
`src/core/legacy.ts`. The health index appears only as an optional column, labelled
"Legacy health index (φ-weighted NFPA, Jabbari 2018)", which is off by default and carries
a caveat. Hazards in the main UI are per-solvent flags plus a per-blend compliance list.

### D6. Legacy-only extras [User]
Three legacy features are ported as opt-in features marked experimental:

- **Temperature correction:** v2.1's exponential form, with α = 1×10⁻³ K⁻¹ by default; a
  per-solvent α is used if one is supplied.
- **Evaporation path:** v2.1's first-order model, φᵢ(t) ∝ φᵢ⁰·e^(−12·Eᵢ·t).
- **Immiscible-pair filter:** a user-editable list, seeded with the 24 v2.1 pairs.

### D7. Exact solver for each fixed solvent set
Minimizing Ra² for a fixed set, subject to Σφ = 1 and loᵢ ≤ φᵢ ≤ hiᵢ, is a convex QP. It
is solved exactly by checking every face: each component is free, at its lower bound, or
at its upper bound (3ⁿ cases, n ≤ 4). On each face the equality-constrained least-squares
KKT system is solved, and the best feasible point wins. Faces with a singular system are
skipped; this is safe because their minimum is also reached on a lower-dimensional face
that is checked anyway.

Faces are visited in order of increasing number of fixed components. The search stops at
the first primal-feasible face point that also satisfies the KKT sign conditions
(multiplier μ with ∇fᵢ + μ = 0 for free i, ≥ 0 at lo, ≤ 0 at hi). Because the problem is
convex, that point is the global optimum. This made the search 3–5× faster, to about
50k ternary and 35k quaternary sets/s in Node 24. If no face passes, for example through
round-off, the full enumeration still decides.

This is the same problem L0, L1, L2 and L3 solve, so it reproduces their results to within
their own solver accuracy. It is never worse: on PA11 (2019), Ra is always ≤ the published
R.

### D8. Exhaustive enumeration
Every C(n, k) subset of the user's candidate pool is evaluated (k = 2…4), with progress
reporting and cancellation in a Web Worker. Two legacy behaviours are not reproduced: L0's
index-adjacent enumeration (81,085 sets) and L2's heuristic search for 4-component blends.

### D9. Per-component fraction limits are constraints
Min/max fractions are bounds inside the QP, so the optimum respects them. L2 instead
rejected any optimum that broke them, which is wrong.

### D10. RED classification
- **Good:** RED < 1 − b.
- **Borderline:** |RED − 1| ≤ b.
- **Poor:** RED > 1 + b.

The band half-width b defaults to 1×10⁻⁹, which is exactly the spec's "RED = 1" up to
floating-point error. It can be set in Settings, for example 0.05 to mark a visible
borderline band.

### D11. Target-set (selective) objective
The objective is the worst-case selectivity margin:

S = min( minₐ(1 − RED_a), min_b(RED_b − 1) )

where *a* runs over the materials to dissolve and *b* over the materials to leave
undissolved. It is maximized.

- S > 0 exactly when the blend is selective, and maximizing S balances both requirements.
- The first candidate tried, min RED_b − max RED_a, was rejected because it rewarded
  solvents that are far from *both* materials (found by a test).
- S is not concave, so the optimum for each set is found by a lattice scan (resolution
  1/60, 1/24 or 1/12 for 2, 3 or 4 components) followed by a pairwise-transfer pattern
  search. It is exact for single solvents and accurate to the lattice resolution plus a
  local polish for blends. The UI labels it as heuristic.

### D12. Structure-based HSP prediction is not ported
The legacy `predict.html` (RDKit-WASM plus a ridge-refitted Hoftyzer–Van Krevelen
model) stays in `/legacy`. Spec §10 puts prediction out of scope, and the model's
training data, applicability domain and validation have not been audited.
`predictHSP(smiles)` is a stub that throws "not implemented".

### D13. Solvents with no boiling point under a boiling-point constraint
When a bp limit is active, a candidate with no bp is excluded, and the exclusion list
says so ("boiling point unknown"). Likewise, with a cost weight > 0, a candidate with no
cost is excluded.

### D14. Single solvents and the global fraction limits
The global min/max fraction limits apply to the components of blends; single solvents
(k = 1) are exempt. A solvent's own max-fraction cap still applies, so a solvent capped
at 30 % is never proposed on its own.

### D15. Default solvent database
The default database uses Hansen (2007) handbook values, cross-checked by the policy in
`docs/DATA.md`: 180 solvents, 138 cross-checked, 42 single-source (flagged), 10 omitted
because sources conflicted. Where HSPiP (Abbott 2013) revised a value, the handbook value
is kept and the revision is quoted in `notes`, because the spec asks for handbook values.

### D16. No shipped polymer spheres; synthetic demo data
The materials table starts empty (the spec says it is user-created). The demo test set is
synthetic and labelled as such. Nothing that looks like experimental data is fabricated.

## Engineering

### E1. Legacy sources
The originals were not in the repo. They were reconstructed from the user's Claude data
export (the desktop and Hansen Solvent Finder versions) and from `~/Documents/Codex`
(OpenHSP Lab). See `legacy/README.md`. The originals were copied, not moved.

### E2. TypeScript 6.0
TypeScript 6.0.x is used rather than 7.0, because `typescript-eslint` 8.74 supports only
TypeScript below 6.1. `baseUrl` was dropped because it is deprecated in TS 6.

### E3. Plotly bundle
`react-plotly.js/factory` is used with `plotly.js-cartesian-dist-min` (scatter, bar and
ternary traces), which is 1.3 MB instead of 4.6 MB; the 3-D view does not use Plotly (E3a).
Charts are loaded lazily, and so is every page except Explore. jsPDF's optional HTML
renderers (html2canvas, dompurify, canvg) are replaced by an empty module, because the
report never calls them.

`npm audit` lists four moderate advisories in `vite-plugin-pwa` → `workbox-build` → `glob`.
They affect a build-time tool that only reads `dist/`. Do not force `minimatch` 11 with an
override: `glob` then matches nothing and the service worker precaches no app files, with no
build error. `e2e/offline.spec.ts` guards against that.

### E3a. The 3-D Hansen space is the app's own SVG renderer
Plotly's 3-D scenes need WebGL and the 4.6 MB Plotly chunk, and on real data they framed
the space badly: a few far solvents (water, δH 42) stretched the box into a thin column
with a small sphere at the bottom. The 3-D Hansen space is therefore drawn by
`src/charts/HansenSpace3D.tsx` as SVG with an orthographic camera (`scene3d.ts`):
- it renders in every browser, at once, with no WebGL;
- the sphere's outline is exact for any angle (the projected ellipse P·M·Pᵀ), and the box
  is framed on the sphere and the 4th–96th percentile of a large solvent set ("Show all"
  shows everything; small sets such as fit data are never trimmed);
- exports are true vector SVG, PNG is rasterised in the browser, and the PDF report uses
  the same path. A figure that leaves distant solvents out says so in a note.
Plotly still draws the 2-D charts.

### E4. shadcn/ui
The `radix-nova` style is used with the `cn` helper package published by shadcn (it
replaces clsx + tailwind-merge). The `next-themes` dependency was removed; the app passes
the theme itself.

### E5. Git
The repository was created for this project, and `main` holds one commit per build step
at the user's request.

### E6. PWA, routing and security headers
- **PWA:** `vite-plugin-pwa` with the "prompt" update strategy: a toast offers a reload,
  so the app never reloads unexpectedly. Plotly (4.6 MB) and the PDF fonts are precached,
  so everything, including the report, works offline.
- **Routing:** hash routing (`#/explore`), so no server rewrites are needed.
- **CSP:** `script-src 'self'` with no `unsafe-eval`. Plotly's 3-D, 2-D and ternary traces
  were verified to work under it with the smoke test and manual flows. `style-src` allows
  `'unsafe-inline'` because Plotly injects styles.

### E7. PDF report
- **Text:** jsPDF with an embedded DejaVu Sans font, lazy-loaded only for reports, so that
  δ, ½, Σ, ≥ and subscripts render.
- **Figures:** rendered off-screen with the same chart components in publication style,
  then rasterised (`Plotly.toImage` for the 2-D charts, the browser's own SVG renderer
  for the 3-D Hansen space).

### E8. Accessibility
- **Audit:** axe-core (WCAG 2 A/AA) reports 0 violations on all six pages in light and
  dark mode. Plotly internals are excluded; every chart has a table-view equivalent.
- **Keyboard:** a skip link, keyboard row navigation in tables, and Alt+1…6 for pages.

