/** Application version and build date (injected by Vite `define`). */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0-dev';
export const BUILD_DATE: string = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : 'unknown';
export const APP_NAME = 'HSP Solvent Optimizer';
