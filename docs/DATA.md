# Data: default solvent database and file formats

> **⚠ Values must be verified by the user against the primary source before
> publication use.** The same notice is in the header of `src/data/solvents.json`
> (`_NOTICE`), and the app shows it in the Library.

## `src/data/solvents.json`

180 solvents. Each record has:

- `id`, `name`, `cas`
- `dD`, `dP`, `dH` (MPa½), `molarVolume` (cm³/mol), `boilingPoint` (°C)
- `class` and hazard `flags`
- `source`, `crossChecked`, `crossCheck` (the sources that agree), and optional `notes`
  (which record any disagreeing values)

### How it was built (`scripts/data/build_solvents.py`)

1. A draft list (`scripts/data/solvents_draft.py`) was written from Hansen (2007),
   *Hansen Solubility Parameters: A User's Handbook*, 2nd ed., Appendix A, Table A.1.
   It covers HSP, molar volume, CAS, boiling point and flags.
2. Every row was cross-checked against independent public tables. These are **not**
   redistributed here; the script lists their URLs.

   | Source | Rows | Nature |
   |---|---|---|
   | Accu Dyne Test table | 89 | HSP column taken from Hansen (2007) |
   | Jabbari et al. 2019, Table 1 (PA11 paper) | 29 | Compiled from ASTM STP1133, Hansen, Mark, Barton |
   | Abbott (2013), `HSP_Calculations.xlsx` | 86 | HSPiP values; some revised relative to Hansen (2007) |
   | Stenutz, Hansen parameter table | 187 | Mixed compilation in (cal/cm³)½ (×2.0455) |

3. Each row was then handled by this policy:
   - **Accu Dyne lists the CAS:** its Hansen-2007 HSP and molar volume are used.
   - **Otherwise, the drafted value agrees (±0.1 MPa½ per component) with another
     source:** the value is kept, and the agreeing sources are recorded.
   - **Sources conflict, and the PA11 table lists the solvent:** the PA11 value is used.
   - **Sources conflict, with no PA11 row:** the solvent is **omitted**, as "if unsure,
     omit" requires.
   - **No independent source lists the solvent:** it is kept with `crossChecked: false`.

### Result

| Outcome | Count |
|---|---|
| Kept, cross-checked (`crossChecked: true`) | 138 |
| Kept, single source (`crossChecked: false`) | 42 |
| Omitted (conflicting sources) | 10: butyl lactate, dimethyl carbonate, ethylene carbonate, γ-butyrolactone, diisopropyl ether, dibutyl ether, isooctane, 1,1-dichloroethane, sulfolane, acetic anhydride |
| Of the 74 Accu Dyne matches, recalled values corrected | 3: methanol δD 14.7 → 15.1; water δD 15.5 → 15.6; epichlorohydrin (19.0, 10.2, 3.7) → (18.9, 7.6, 6.6) |

The recalled values matched Accu Dyne's Hansen (2007) values exactly in 71 of 74 cases.

**Revised-value notes.** For several solvents, HSPiP (Abbott 2013) gives revised values
that differ from Hansen (2007): 1,4-dioxane, dichloromethane, cyclohexanone, m-cresol,
methanol, 2-methoxyethanol, isophorone, methyl oleate and diethyl ether. The handbook
value is kept, and the HSPiP value is quoted in `notes`. Tetrachloroethylene uses the PA11
paper value (19.0, 6.5, 2.9) because the drafted value conflicted.

**Hazard flags are indicative.** They were assigned from CLP harmonised classifications
and REACH lists as known at build time: Flam. Liq. 1/2, CMR 1A/1B, SVHC Candidate List,
Annex XVII, Acute Tox. 1–3, ozone-depleting, solid at 25 °C, peroxide former. Always check
the current ECHA C&L Inventory and the supplier SDS. Flags are used only for
user-controlled exclusions and for the per-blend compliance list. The app never computes
a mixture hazard score (the legacy health index is a labelled optional column; see
`docs/DECISIONS.md` D5).

Rebuild:

```sh
mkdir -p /tmp/hspref && cd /tmp/hspref
curl -L -o accudyne.html https://www.accudynetest.com/solubility_table.html
curl -L -o abbott.xlsx   https://www.hansen-solubility.com/contents/HSP_Calculations.xlsx
curl -L -o stenutz.html  https://www.stenutz.eu/chem/solv24.php
pip install openpyxl
python3 scripts/data/build_solvents.py /tmp/hspref
```

## Materials

The materials table starts **empty**: materials are created by the user (by hand, by CSV
import, or with "Save fitted sphere"). No polymer spheres are shipped. The legacy v2.1
polymer table contained 16 "estimated" spheres and some values that disagree with the
literature, so it was not carried over.

## Sample test data

The Fit page's "Load demo data" button provides a **synthetic** test set. It takes 30 real
solvent HSPs and scores them against a fictional sphere (18.0 / 9.0 / 7.0 MPa½,
R₀ 7.5); solvents within ±3 % of the surface get a score of 0.5. It is labelled "not
experimental" everywhere it appears.

## CSV formats

Header names are case-insensitive. Common aliases are accepted (`delta_D`, `δD`, `R0`,
`bp`), and decimal commas are allowed. Download templates from the Library page.

| File | Required columns | Optional columns |
|---|---|---|
| Solvents | `name, dD, dP, dH` | `cas, molarVolume, boilingPoint, vaporPressure, density, viscosity, surfaceTension, flags, tags, source, notes` (flags and tags separated by `;`) |
| Materials | `name, dD, dP, dH, R0` | `source, notes` |
| Test results | `solvent, score` | `dD, dP, dH` (needed when the solvent is not in the library) |

- Scores may be a number from 0 to 1, or `good`/`bad`, `yes`/`no`, `+`/`-`, `partial`.
- Solvents are matched to the library by name or CAS.
- An import with any error imports nothing, and every error is reported with its row
  number.
- On export, text cells that a spreadsheet would execute as formulas are prefixed with an
  apostrophe.

## Project files

`*.hsp.json` (`format: "hsp-solvent-optimizer-project"`, `schemaVersion: 1`) contains every
solvent (defaults included, with any edits), material, test set, immiscible pair and
setting. The file is validated on load, and loading it replaces the current workspace.
