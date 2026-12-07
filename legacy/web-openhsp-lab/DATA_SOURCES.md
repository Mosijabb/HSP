# Data sources and redistribution

## Included demonstration data

The six substances and target in `src/demo.ts` and `public/demo.csv` are fictional, newly generated software examples. Their parameter values are arbitrary and not recommendations. They have no real CAS identifiers, hazard assertions or experimental measurement provenance. The target is not a PA11 or PA66 preset.

Synthetic example data is dedicated to the public domain under [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/). This dedication is separate from the proposed MIT application code license. See `DATA_LICENSE.md`. No commercial HSP/HSPiP datasets were copied or scraped. No employer-owned sources were available or reused.

## User imports

CSV requires a name and three finite HSP coordinates, with optional units and provenance. Optional CAS, source, license, method, temperature, uncertainty, notes, component hazards and hazard source are retained. Source and license omissions show “unknown”; the app does not establish permission to redistribute an imported dataset or verify citations automatically. CAS is metadata; it is not validated against a chemical registry. Duplicate nonblank CAS entries are rejected.

Before adding real data to a release, verify original provenance, units, measurement/estimation conditions, transcription and explicit redistribution terms. An open-access paper may contain third-party tables whose license differs. A license field entered by a user is a claim requiring verification, not a license grant. Keep provenance for each record and document transformations.

Hazard notes are presented as sourced only when both text and a source are supplied, but the source's factual content is not audited by the app. No source means hazard knowledge remains unknown; unsourced notes are marked separately. An included citation alone is not independent hazard validation. No blend is labeled safe, non-toxic or green.

## Research targets pending

The brief reports PA11 (17.0,4.4,10.6) and PA66 (18.5,5.1,12.2). These have not been verified against supplied PDFs, so they are not selectable presets. If later confirmed, add editable paper-reported presets with full source context and R0 unknown unless independently reported. They must not be described as constants for every grade or test condition.
