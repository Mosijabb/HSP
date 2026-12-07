import { DisplaySettings } from '@/components/Inspector';

export function FitHelp() {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <h2 className="text-sm font-semibold">How the fit works</h2>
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
