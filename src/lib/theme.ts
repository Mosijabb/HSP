import { useEffect, useSyncExternalStore } from 'react';
import { useApp } from '@/store/app';

const mq = () => window.matchMedia('(prefers-color-scheme: dark)');

function subscribe(cb: () => void) {
  const m = mq();
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}

/** Effective colour mode ('light' | 'dark') from the preference and the OS setting. */
export function useEffectiveMode(): 'light' | 'dark' {
  const pref = useApp((s) => s.theme);
  const publication = useApp((s) => s.publication);
  const osDark = useSyncExternalStore(
    subscribe,
    () => mq().matches,
    () => false,
  );
  // Publication mode always renders on white.
  if (publication) return 'light';
  return pref === 'system' ? (osDark ? 'dark' : 'light') : pref;
}

/** Keeps the `dark` class on <html> in sync with the preference. */
export function useApplyTheme(): 'light' | 'dark' {
  const mode = useEffectiveMode();
  useEffect(() => {
    document.documentElement.classList.toggle('dark', mode === 'dark');
    document.documentElement.style.colorScheme = mode;
  }, [mode]);
  return mode;
}
