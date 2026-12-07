/**
 * Core types for Hansen solubility parameter (HSP) calculations.
 *
 * Units: every HSP component, distance (Ra) and radius (R0) is in MPa^0.5.
 * Vector order is always (δD, δP, δH): dispersion, polar, hydrogen bonding.
 */

/** A point in Hansen space: [δD, δP, δH] in MPa^0.5. */
export type HSP = readonly [dD: number, dP: number, dH: number];

/** A Hansen solubility sphere: centre (the solute's HSP) and interaction radius R0. */
export interface Sphere {
  readonly center: HSP;
  /** Interaction radius R0 in MPa^0.5; must be finite and > 0. */
  readonly r0: number;
}

/** Three-way solvent-quality classification derived from RED. */
export type REDClass = 'good' | 'borderline' | 'poor';

/** Per-component bounds on volume fraction (0 ≤ lo ≤ hi ≤ 1). */
export interface FractionBounds {
  readonly lo: readonly number[];
  readonly hi: readonly number[];
}

/** Optional per-solvent descriptors. Only the fields that are present are displayed. */
export interface SolventDescriptors {
  /** Molar volume, cm³/mol (mL/mol). */
  molarVolume?: number;
  /** Normal boiling point, °C. */
  boilingPoint?: number;
  /** Vapour pressure at 20–25 °C, kPa. */
  vaporPressure?: number;
  /** Density at 20–25 °C, g/cm³. */
  density?: number;
  /** Dynamic viscosity at 20–25 °C, mPa·s. */
  viscosity?: number;
  /** Surface tension at 20–25 °C, mN/m. */
  surfaceTension?: number;
  /** Relative evaporation rate (n-butyl acetate = 1). Used by the legacy evaporation model. */
  evaporationRate?: number;
  /** Cubic thermal-expansion coefficient α, 1/K. Used by the optional temperature correction. */
  thermalExpansion?: number;
  /** NFPA 704 health rating 0–4 (legacy health index only). */
  nfpaHealth?: number;
  /** Legacy v2.1 GHS hazard tier 0–3 (legacy green score only). */
  ghsTier?: number;
  /** Relative cost per volume (arbitrary user units), used by the optional cost weight. */
  cost?: number;
}
