# Scientific methods — version 1.0.0

Algorithm identifier: `bounded-active-set-1`. Theoretical screening only, not experimental validation.

## Equations and units

HSP component coordinates and distances are in MPa^(1/2). For volume fractions phi_i >= 0 summing to 1:

```
delta_mix,k = sum_i(phi_i * delta_i,k), k = D, P, H
Ra² = 4*(delta_mix,D - delta_target,D)²
    + (delta_mix,P - delta_target,P)²
    + (delta_mix,H - delta_target,H)²
Ra = sqrt(Ra²)
RED = Ra/R0, only for known finite positive R0
```

Ideal linear mixing is an approximation. Missing R0 yields no RED or sphere membership. RED < 1 means inside the specified empirical HSP sphere, RED = 1 on its boundary, and RED > 1 outside. Neither RED nor parameter proximity is a dissolution probability. The UI uses literal RED comparisons; values close to 1 must be interpreted with numerical and empirical uncertainty.

The transformation `(2*delta_D,delta_P,delta_H)` makes the metric Euclidean. No unscaled ordinary sphere is plotted. Temperature, concentration, crystallinity, molecular weight, grade and provenance are context only, not correction terms. Miscibility cannot be established from delta_P similarity. Hazard scores are not averaged; there is no mixture classification.

## Fixed-set convex quadratic solver

For one fixed set, transformed mixture coordinates are affine in phi, so Ra² is a positive-semidefinite convex quadratic with linear box bounds and a sum constraint. This is not a linear program. “Simplex” may describe the composition geometry; Dantzig's LP simplex is not used.

- Reject malformed bounds. Detect infeasibility using sum(lower) > 1 or sum(upper) < 1, subject only to 1e-10 roundoff.
- One component: phi = 1, subject to bounds.
- Two components: reduce to a bounded line segment. Project the target onto that segment and clamp the analytical optimum to the feasible interval. Check both endpoints too.
- Three components: the feasible domain is a polygon formed by intersecting a triangle with component bounds. For each component fixed at each lower/upper bound, solve the remaining binary segment. These faces include every polygon edge and vertex. Also compute the unconstrained plane projection and accept it if it lies in the feasible polygon. A cross-product formula avoids cancellation from subtracting nearly equal Gram products in near-collinear cases.
- If transformed coordinates are exactly collinear or identical, any optimum has a representative on a boundary; the boundary candidates suffice. The solver returns a single deterministic best representative, not every point of a continuum of optima. Floating-point ordering may select a different equally good representative on different engines.

Convexity establishes global optimality for a fixed feasible set in exact arithmetic. JavaScript double precision and checked tolerances bound the practical claim: this is a numerically tested implementation, not a formally certified solver. Extremely ill-conditioned data may lose fraction accuracy even when distance accuracy is good. The cross-product branch and all boundaries compete by the actual computed distance.

## Tolerances, enumeration and output

Fraction feasibility/sum tolerance is absolute 1e-10. Solver values at most that far outside bounds are clamped, then normalized only if the total differs from one by at most 1e-10. User compositions with fractions outside [0,1] or sums outside tolerance are rejected, never silently repaired. Coordinates are limited to finite nonnegative 0–1000 MPa^0.5 as a practical numerical input range.

Enumerate all included singles and all unordered pairs/triples up to the selected maximum. Per-record bounds apply within each set only; a positive lower bound does not mandate participation in other sets. At 60 candidates, singles + pairs + triples contains 36,050 sets. Report considered, feasible and distinct composition counts. Output retains the best 500 distinct compositions; full enumeration is still complete. “Globally best among searched sets” does not cover four-or-more-component mixtures or excluded/nonprovided solvents.

Deduplication sorts solvent IDs, omits exactly zero fractions, and quantizes fractions to 1e-10 for comparison. Different chemical IDs with identical HSP coordinates remain distinct compositions. Very close fractions on opposite quantization boundaries may retain separate rows; this is not a claim to canonicalize all numerical equivalences. Display removes only exactly zero components; positive tiny components remain visible in scientific notation. Nonzero tiny distances are never shown as an unexplained exact zero. Exports preserve raw double precision.

Search runs in bounded batches inside a dedicated Web Worker, yielding between batches and posting progress every 100 sets and at completion. Cancellation terminates the worker, clears output and discards partial rankings. Input changes also terminate ongoing work. A new search creates a fresh worker and stale worker callbacks cannot replace current results.

## Evidence and reference reproduction

The brief supplied the explicit equations and references:

1. Jabbari et al. (2018), *Computer-Aided Theoretical Solvent Selection using the Simplex Method Based on Hansen Solubility Parameters (HSPs)*. https://doi.org/10.4172/2165-7866.1000242
2. Jabbari et al. (2019), *Finding Solvent for Polyamide 11 Using a Computer Software*. https://doi.org/10.1515/zpch-2018-1299

No supplied PDFs were available for an audit. Titles/DOIs are credited as provided; tables, units, solver descriptions and target coordinates have not been reproduced from the papers. PA11/PA66 presets are deliberately omitted until PDFs confirm values and context. No prior predictor, training dataset or evaporation code was available. This version has no such modules and makes no claims about their validity.

Synthetic numerical testing checks the stated equations and optimization behavior, including independent dense-grid objectives. It establishes software behavior, not predictive validity for real materials. Future assumed-distribution Monte Carlo propagation must be distinguished from experimentally calibrated predictive uncertainty.
