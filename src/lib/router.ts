/**
 * Minimal hash router (#/explore, #/fit, …). Hash routing works on any static host and
 * offline in the PWA without server rewrites.
 */
import { useSyncExternalStore } from 'react';

export const ROUTES = ['explore', 'fit', 'optimize', 'library', 'projects', 'about'] as const;
export type Route = (typeof ROUTES)[number];

export function parseRoute(hash: string): Route {
  const r = hash.replace(/^#\/?/, '').split(/[/?]/)[0] as Route;
  return ROUTES.includes(r) ? r : 'explore';
}

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  return useSyncExternalStore(
    subscribe,
    () => parseRoute(window.location.hash),
    () => 'explore' as Route,
  );
}

export function navigate(route: Route): void {
  window.location.hash = `/${route}`;
}
