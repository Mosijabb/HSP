/**
 * Extension point for predicting HSP from molecular structure (spec §10: out of scope).
 *
 * The earlier browser version (legacy/web-hansen-solvent-finder/predict.html) had an
 * RDKit-WASM, Hoftyzer–Van Krevelen group-contribution predictor refitted by ridge
 * regression. It is not ported: its training data, applicability domain and validation
 * still need an audit before predictions can be offered (docs/DECISIONS.md D12).
 *
 * A future implementation must keep this signature and must report uncertainty that is
 * calibrated against held-out experimental data.
 */
import type { HSP } from './types';

export interface HSPPrediction {
  readonly hsp: HSP;
  /** One-standard-deviation uncertainty per component, MPa^0.5. */
  readonly uncertainty: HSP;
  /** Model identifier and version. */
  readonly model: string;
}

/**
 * Predicts (δD, δP, δH) from a SMILES string.
 * @throws Always: "not implemented".
 */
export function predictHSP(smiles: string): Promise<HSPPrediction> {
  void smiles;
  return Promise.reject(new Error('predictHSP: not implemented'));
}
