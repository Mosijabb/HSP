/**
 * Scientific core of the HSP Solvent Optimizer: pure TypeScript, no DOM, fully tested.
 * Units: MPa^0.5 throughout. Vector order: (δD, δP, δH).
 */
export * from './types';
export * from './hsp';
export * from './blend';
export * from './qp';
export * from './optimize';
export * from './selective';
export * from './fit';
export * from './legacy';
export * from './predict';
export { binomial, combinations, mulberry32 } from './math';
