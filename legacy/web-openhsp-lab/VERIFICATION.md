# Verification report

Date: 2026-10-11. Fresh implementation; no previous source audit was possible. Tested locally with Node.js 24.18.0 and the Codex in-app Chromium browser. This is software verification, not experimental or predictive validation.

## Automated

`npm run build` passed TypeScript strict checking and Vite production bundling. `npm test` passed 20 Vitest tests:

- Identity metric; dispersion-only difference 1 gives Ra 2; polar/hydrogen-only difference 1 gives Ra 1.
- Midpoint volume mixing; rejection of invalid/negative/nonfinite/non-normalized fractions.
- Missing R0, valid RED and invalid radii/coordinates.
- Analytical binary optimum, binary edge and asymmetric bounds.
- Known ternary interior, edge and fixed-composition optima.
- Identical, collinear, nonunique and nearly collinear cases.
- Infeasible/invalid bounds; excluded records and zero-component deduplication; complete-set counts.
- Independent dense-grid objective on 16 seeded synthetic ternary cases, half with bounds. Grid spacing 0.005 (up to 20,301 sampled points per case). Solver distance never exceeded the grid minimum by more than 1e-9; the grid/solver gap stayed below 0.18 MPa^0.5. This is a sanity check, not a formal proof or independent production solver comparison.
- Bounded search progress and synchronous/batched search equivalence.
- JSON input/result recalculation round trip.
- CSV round trip with quoted commas, escaped quotes and newlines; malformed CSV, missing values, nonfinite values, incorrect units and duplicate records.
- Duplicate CAS, input-size limit and unsupported project format.
- Spreadsheet formula protection and unrounded result serialization.

## Browser checks

Verified the actual development UI and separately the production build served with Vite preview:

- Fictional demo completes all 41 single/binary/ternary sets. Production single-only mode considers six sets. Excluding one demo record reduces full search to 25 sets.
- Radius 5 enabled RED; saving a JSON project produced a local file with all inputs and 29 retained results. Reopening preserved the radius and recalculated 41 sets.
- Manual addition of a fictional record equal to the target ranked with Ra = 0.
- Imported a 60-record fictional stress CSV. Observed progress (100 sets); full search completed all 36,050 feasible sets and reported 15,915 distinct compositions, retaining at most 500 results.
- Clicked Cancel during an active batched worker search: status showed “Search cancelled. No partial ranking retained.” and results/export controls were absent. A subsequent search completed normally.
- An invalid CSV with NaN showed a row/coordinate-specific error and retained the previous inputs. A 120% lower bound showed an explicit validation error before search.
- Production candidate/result CSV export buttons were exercised, but completion of those file downloads was not verified; their content/round-trip behavior is covered by automated serializer tests. The separate completed JSON download was inspected locally.
- Editor Escape dismissal and Tab cycling from Save back to the Close button. Labels/focus indicators, methods/citations page and table/text alternatives inspected.
- Responsive checks at 390 × 844 and 1280 × 1100. Fixed a hidden accessibility-label overflow discovered on mobile. After the fix, document scroll width equaled its 375px client width (scrollbar excluded); wide tables scroll inside their wrappers.
- No browser warning/error console entries observed in the checked production workflow.

Screenshot: `../openhsp-preview.jpg`. The ZIP contains source, lockfile, documentation, fictional demonstration data and the production build; node_modules is excluded.

## Practical limits

No automated full browser regression suite, screen-reader audit, exhaustive solver fuzzing, independent reference QP solver, cross-browser testing or published-host/CSP-header verification was performed. Worker cancellation was manually tested in the in-app browser. Tests use fictional data only. Paper PDFs, real solvent-data rights, calibrated ML accuracy, dissolution, miscibility and hazards have not been experimentally verified. No prediction or evaporation module is exposed. The working name remains provisional and the code license is proposed for review before public release. Nothing was deployed externally.
