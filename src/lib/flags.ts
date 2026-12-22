/** Display names for the hazard / compliance flag keys stored in the database and in CSV files. */
const LABELS: Record<string, string> = {
  flammable: 'Flammable',
  'cmr-1a-1b': 'CMR 1A/1B',
  'reach-svhc': 'REACH SVHC',
  'reach-annex-xvii': 'REACH Annex XVII',
  'acute-tox-1-3': 'Acute tox. 1–3',
  'ozone-depleting': 'Ozone-depleting',
  'solid-25c': 'Solid at 25 °C',
  'peroxide-former': 'Peroxide former',
};

/** Readable name of a flag. User-defined flags are shown as typed. */
export const flagLabel = (flag: string): string =>
  Object.hasOwn(LABELS, flag) ? LABELS[flag]! : flag;

/** True if a lower-case query matches the flag's key or its display name. */
export const flagMatches = (flag: string, query: string): boolean =>
  flag.toLowerCase().includes(query) || flagLabel(flag).toLowerCase().includes(query);
