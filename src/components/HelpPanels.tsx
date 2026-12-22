import { DisplaySettings } from '@/components/Inspector';

export function FitHelp() {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <h2 className="eyebrow">How the fit works</h2>
      <p className="text-muted-foreground">
        <strong className="text-foreground">Desirability (default).</strong> Each solvent gets Aᵢ =
        1 if it is classified correctly, e<sup>−(Ra−R0)</sup> if it is a good solvent outside the
        sphere, and e<sup>−(R0−Ra)</sup> if it is a bad solvent inside. DATA FIT = (Π Aᵢ)
        <sup>1/n</sup> is maximised. When fits tie, the smallest R0 wins (Hansen 2007; HSPiP).
      </p>
      <p className="text-muted-foreground">
        Scores between 0 and 1 weight both penalties: ln Aᵢ = −s·max(0, Ra−R0) − (1−s)·max(0,
        R0−Ra). A score of 0.5 therefore pulls the solvent onto the sphere surface.
      </p>
      <p className="text-muted-foreground">
        <strong className="text-foreground">Legacy v2.1.</strong> Minimises (misclassified count) +
        0.01·R0, with good meaning score ≥ 0.5. Use it only to reproduce older results.
      </p>
      <p className="text-muted-foreground">
        For any centre, the optimal R0 is computed exactly. The centre is found by seeded
        differential evolution followed by a Nelder–Mead polish, so the same data and seed always
        give the same result.
      </p>
      <p className="text-xs text-muted-foreground">
        A perfect fit (DATA FIT = 1) is usually not unique: many spheres can separate the data.
        Report how many solvents were tested and how many were misclassified, and test solvents that
        lie near the boundary.
      </p>
      <DisplaySettings showColorBy={false} />
    </div>
  );
}

export function OptimizeHelp() {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <h2 className="eyebrow">How the optimizer works</h2>
      <p className="text-muted-foreground">
        For every subset of the candidate pool (1–4 components), the composition that minimises Ra²
        to the target, under Σφ = 1 and the fraction limits, is found{' '}
        <strong className="text-foreground">exactly</strong>. The problem is a convex QP, so the
        solver enumerates the faces of the composition polytope. Blends are ranked by Ra (= RED·R0).
      </p>
      <p className="text-muted-foreground">
        Mixing is linear in volume fraction (Hansen 2007). Miscibility of the components is{' '}
        <strong className="text-foreground">not</strong> checked. ΔP (max − min δP) is the papers'
        heuristic and is offered as an optional filter.
      </p>
      <p className="text-muted-foreground">
        Compliance flags list every flagged component in a blend. No mixture hazard score is
        computed. The legacy health index is an opt-in column for reproducing published tables.
      </p>
      <p className="text-muted-foreground">
        <strong className="text-foreground">Target-set mode</strong> maximises S = min(1 − RED
        <sub>dissolve</sub>, RED<sub>avoid</sub> − 1). S &gt; 0 means selective. For blends this
        objective is not convex, so a lattice scan with a local polish is used (exact for single
        solvents).
      </p>
      <DisplaySettings showColorBy={false} />
    </div>
  );
}
