/** Scrolls freshly computed results into view, once React has rendered them. */
export function reveal(el: HTMLElement | null): void {
  if (!el) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(
    () => el.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }),
    60,
  );
}
