/** About: formulas, references, version, how to cite, limitations and privacy (spec §6.6). */
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DATA_REFERENCES, DEFAULT_DB_VERSION } from '@/lib/defaultData';
import { downloadText } from '@/lib/download';
import { reveal } from '@/lib/reveal';
import { APP_NAME, APP_VERSION, BUILD_DATE } from '@/lib/version';

function Eq({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-md border bg-muted/40 px-3 py-2 font-mono text-sm">
      {children}
    </div>
  );
}

const BIBTEX = `@article{Jabbari2018HSP,
  author  = {Jabbari, Mostafa and Lundin, Magnus and Hatamvand, Mohammad and Skrifvars, Mikael and Taherzadeh, Mohammad},
  title   = {Computer-Aided Theoretical Solvent Selection using the Simplex Method Based on Hansen Solubility Parameters (HSPs)},
  journal = {Journal of Information Technology \\& Software Engineering},
  volume  = {8},
  number  = {4},
  pages   = {242},
  year    = {2018},
  doi     = {10.4172/2165-7866.1000242}
}
@article{Jabbari2019PA11,
  author  = {Jabbari, Mostafa and Lundin, Magnus and Bahadorikhalili, Saeed and Skrifvars, Mikael and Taherzadeh, Mohammad J.},
  title   = {Finding Solvent for Polyamide 11 Using a Computer Software},
  journal = {Zeitschrift f{\\"u}r Physikalische Chemie},
  volume  = {234},
  number  = {3},
  pages   = {517--529},
  year    = {2020},
  doi     = {10.1515/zpch-2018-1299}
}
@software{HSPSolventOptimizer,
  title   = {${APP_NAME}},
  version = {${APP_VERSION}},
  year    = {${BUILD_DATE.slice(0, 4)}},
  note    = {Client-side web application; see CITATION.cff}
}
`;

const KBD = 'rounded border bg-muted px-1.5 py-0.5 font-mono text-xs';
const SECTION = 'flex scroll-mt-4 flex-col gap-2 border-t pt-6';

const CONTENTS = [
  ['formulas', 'Formulas'],
  ['limitations', 'Limitations'],
  ['references', 'References'],
  ['cite', 'How to cite'],
  ['keyboard', 'Keyboard'],
  ['privacy', 'Privacy'],
] as const;

/** In-page contents. The URL hash belongs to the router, so these scroll without changing it. */
function Contents() {
  return (
    <nav aria-label="On this page" className="hidden lg:block">
      <div className="sticky top-6 flex flex-col gap-0.5">
        <p className="eyebrow mb-1 px-2">On this page</p>
        {CONTENTS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => reveal(document.getElementById(id))}
            className="rounded-md px-2 py-1 text-left text-sm text-muted-foreground transition-colors outline-none hover:bg-card hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function AboutPage() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[11rem_minmax(0,50rem)]">
      <Contents />
      <article className="panel flex min-w-0 flex-col gap-6 p-5 text-sm leading-relaxed md:p-8">
        <section>
          <h2 className="text-lg font-semibold">
            {APP_NAME} <span className="font-normal text-muted-foreground">v{APP_VERSION}</span>
          </h2>
          <p className="text-muted-foreground">
            Build {BUILD_DATE} · default solvent database v{DEFAULT_DB_VERSION}. All calculations
            run in your browser; no data leaves your device.
          </p>
          <p className="mt-2">
            A tool for Hansen solubility parameter (HSP) work: it ranks solvents, fits solubility
            spheres to test results, optimizes 2–4 component solvent blends under constraints, finds
            selective solvents for one material over another, and produces publication-quality
            figures. It is a screening tool: HSP proximity does not prove dissolution, miscibility
            or safety.
          </p>
        </section>

        <section id="formulas" className={SECTION}>
          <h3 className="text-base font-semibold">Formulas (units MPa½)</h3>
          <p>Hansen distance and relative energy difference (Hansen 2007, ch. 1):</p>
          <Eq>
            Ra² = 4(δD₁ − δD₂)² + (δP₁ − δP₂)² + (δH₁ − δH₂)²
            <br />
            RED = Ra / R0
          </Eq>
          <p>
            RED &lt; 1 good (inside the sphere), RED = 1 borderline, RED &gt; 1 poor. The borderline
            band can be widened in the display settings.
          </p>
          <p>Blends use linear volume-fraction mixing (Hansen 2007; Jabbari et al. 2018, Eq. 2):</p>
          <Eq>δ_mix,k = Σ φᵢ δᵢ,k, φᵢ ≥ 0, Σ φᵢ = 1</Eq>
          <p>
            For each set of solvents, min Ra² subject to Σφ = 1 and the fraction limits is a convex
            quadratic programme. It is solved <em>exactly</em> by enumerating the faces of the
            composition polytope, with a KKT optimality check, so there is no starting point or
            tolerance tuning. Every subset of the candidate pool is evaluated.
          </p>
          <p>Sphere fitting, desirability (default; Hansen 2007 SPHERE program, HSPiP):</p>
          <Eq>
            Aᵢ = 1 if correct; e^−(Ra−R0) for a good solvent outside; e^−(R0−Ra) for a bad solvent
            inside; DATA FIT = (Π Aᵢ)^(1/n)
          </Eq>
          <p>
            Graded scores s ∈ [0, 1] use ln Aᵢ = −s·max(0, Ra−R0) − (1−s)·max(0, R0−Ra). For a given
            centre, the best R0 is computed exactly (the smallest R0 among ties). The centre is
            found by seeded differential evolution (Storn &amp; Price 1997) followed by Nelder–Mead
            (1965). The legacy v2.1 objective (misclassified + 0.01·R0) is available to reproduce
            older results.
          </p>
          <p>Target-set mode (dissolve A, not B) maximises the worst-case selectivity margin:</p>
          <Eq>S = min( min_a (1 − RED_a), min_b (RED_b − 1) ), S &gt; 0 ⇔ selective</Eq>
          <p>
            Experimental, legacy features: temperature correction δD·e^(−1.25αΔT), δP·e^(−0.5αΔT),
            δH·e^(−(1.22·10⁻³+0.5α)ΔT) (Hansen &amp; Beerbower 1971); a first-order evaporation path
            φᵢ ∝ φᵢ⁰e^(−12Eᵢt); an immiscible-pair filter.
          </p>
        </section>

        <section id="limitations" className={SECTION}>
          <h3 className="text-base font-semibold">Limitations</h3>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              Linear mixing assumes no volume change and no specific interactions. Miscibility of
              blend components is not checked; ΔP is only a heuristic.
            </li>
            <li>
              Temperature, crystallinity, molecular weight and concentration affect solubility but
              are not modelled (except the experimental temperature correction).
            </li>
            <li>
              A sphere fitted with DATA FIT = 1 is usually not unique. Report the number of solvents
              tested.
            </li>
            <li>
              Default solvent values must be verified against the primary source before publication
              use. Hazard flags are indicative only; always check the ECHA C&amp;L Inventory and the
              supplier SDS. No mixture hazard score is computed.
            </li>
          </ul>
        </section>

        <section id="references" className={SECTION}>
          <h3 className="text-base font-semibold">References</h3>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              Jabbari M., Lundin M., Hatamvand M., Skrifvars M., Taherzadeh M. (2018).
              Computer-Aided Theoretical Solvent Selection using the Simplex Method Based on Hansen
              Solubility Parameters (HSPs). <em>J. Inform. Tech. Softw. Eng.</em> 8:242.{' '}
              <a
                className="underline"
                href="https://doi.org/10.4172/2165-7866.1000242"
                target="_blank"
                rel="noreferrer"
              >
                doi:10.4172/2165-7866.1000242
              </a>
            </li>
            <li>
              Jabbari M., Lundin M., Bahadorikhalili S., Skrifvars M., Taherzadeh M.J. (2020).
              Finding Solvent for Polyamide 11 Using a Computer Software. <em>Z. Phys. Chem.</em>{' '}
              234 (3), 517–529 (online 2019).{' '}
              <a
                className="underline"
                href="https://doi.org/10.1515/zpch-2018-1299"
                target="_blank"
                rel="noreferrer"
              >
                doi:10.1515/zpch-2018-1299
              </a>
            </li>
            <li>
              Hansen C.M. (2007). Hansen Solubility Parameters: A User's Handbook, 2nd ed. CRC
              Press, Boca Raton.
            </li>
            <li>
              Hansen C.M., Skaarup K. (1967). The three dimensional solubility parameter – key to
              paint component affinities III. J. Paint Technol. 39, 511–514.
            </li>
            <li>
              Hansen C.M., Beerbower A. (1971). Solubility parameters. Kirk-Othmer Encyclopedia of
              Chemical Technology, Suppl. Vol., 2nd ed., 889–910.
            </li>
            <li>
              Storn R., Price K. (1997). Differential evolution. J. Global Optim. 11, 341–359.
            </li>
            <li>
              Nelder J.A., Mead R. (1965). A simplex method for function minimization. Comput. J. 7,
              308–313.
            </li>
            <li>
              Nocedal J., Wright S.J. (2006). Numerical Optimization, 2nd ed., Springer (§16.1,
              equality-constrained QP).
            </li>
            {Object.entries(DATA_REFERENCES)
              .filter(([k]) => k !== 'Hansen 2007' && k !== 'Jabbari 2019')
              .map(([k, v]) => (
                <li key={k}>{v}</li>
              ))}
          </ol>
        </section>

        <section id="cite" className={SECTION}>
          <h3 className="text-base font-semibold">How to cite</h3>
          <p>
            Please cite the method papers [1, 2] and the software version you used (v{APP_VERSION}).
            Full metadata is in <code>CITATION.cff</code> in the repository.
          </p>
          <pre
            tabIndex={0}
            aria-label="BibTeX citation"
            className="max-h-64 overflow-auto rounded-md border bg-muted/40 p-3 text-xs"
          >
            {BIBTEX}
          </pre>
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => downloadText('hsp-solvent-optimizer.bib', BIBTEX)}
          >
            <Download className="size-4" aria-hidden /> Download BibTeX
          </Button>
        </section>

        <section id="keyboard" className={SECTION}>
          <h3 className="text-base font-semibold">Keyboard</h3>
          <p>
            <kbd className={KBD}>Alt</kbd>+<kbd className={KBD}>1</kbd>…<kbd className={KBD}>6</kbd>{' '}
            switches pages. <kbd className={KBD}>Tab</kbd> moves through every control; in tables,{' '}
            <kbd className={KBD}>↑</kbd>/<kbd className={KBD}>↓</kbd> move between rows and{' '}
            <kbd className={KBD}>Enter</kbd> selects. "Skip to content" appears on the first{' '}
            <kbd className={KBD}>Tab</kbd>.
          </p>
        </section>

        <section id="privacy" className={SECTION}>
          <h3 className="text-base font-semibold">Privacy</h3>
          <p>
            The app has no account, no server and no analytics. Data is stored in your browser
            (IndexedDB) and in files you choose to download. Clearing site data removes it, so save
            projects as files.
          </p>
        </section>
      </article>
    </div>
  );
}
