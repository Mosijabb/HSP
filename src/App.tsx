import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppShell } from '@/components/AppShell';
import { PwaPrompt } from '@/components/PwaPrompt';
import { useDatabaseReady } from '@/hooks/useData';
import { navigate, ROUTES, useRoute, type Route } from '@/lib/router';
import { useApplyTheme } from '@/lib/theme';
import { ExplorePage } from '@/pages/ExplorePage';
import { FitHelp, OptimizeHelp } from '@/components/HelpPanels';
import { APP_NAME } from '@/lib/version';

// Explore is the landing page and ships in the main bundle; the rest load on first visit.
const FitPage = lazy(() => import('@/pages/FitPage').then((m) => ({ default: m.FitPage })));
const OptimizePage = lazy(() =>
  import('@/pages/OptimizePage').then((m) => ({ default: m.OptimizePage })),
);
const LibraryPage = lazy(() =>
  import('@/pages/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);
const ProjectsPage = lazy(() =>
  import('@/pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })),
);
const AboutPage = lazy(() => import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage })));

const TITLES: Record<Route, string> = {
  explore: 'Explore',
  fit: 'Fit a solubility sphere',
  optimize: 'Optimize solvents and blends',
  library: 'Library',
  projects: 'Projects',
  about: 'About',
};

const DESCRIPTIONS: Record<Route, string> = {
  explore: 'Solvents in 3-D Hansen space against a target solubility sphere',
  fit: 'Find the sphere that best separates good and bad solvents from your tests',
  optimize: 'Search single solvents and exact blends that match a target',
  library: 'Solvent and material database, stored in this browser',
  projects: 'Save, load and share complete workspaces',
  about: 'Formulas, references, limitations and how to cite',
};

function page(route: Route): { body: ReactNode; inspector?: ReactNode; bare?: boolean } {
  switch (route) {
    case 'explore':
      return { body: <ExplorePage />, bare: true };
    case 'fit':
      return { body: <FitPage />, inspector: <FitHelp /> };
    case 'optimize':
      return { body: <OptimizePage />, inspector: <OptimizeHelp /> };
    case 'library':
      return { body: <LibraryPage /> };
    case 'projects':
      return { body: <ProjectsPage /> };
    case 'about':
      return { body: <AboutPage /> };
  }
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= ROUTES.length) {
        e.preventDefault();
        navigate(ROUTES[n - 1]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/**
 * Storage writes (IndexedDB via Dexie) run in click handlers that do not all catch
 * errors. A full or blocked store must not fail silently, so any unhandled rejection is
 * shown as a toast.
 */
function useUnhandledRejectionToast() {
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent) => {
      const r: unknown = e.reason;
      const msg = r instanceof Error ? `${r.name}: ${r.message}` : String(r);
      const storage = /Quota|Dexie|IndexedDB|DataError|ConstraintError|Abort/i.test(msg);
      toast.error(storage ? `Could not save to browser storage. ${msg}` : `Error: ${msg}`);
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, []);
}

export function App() {
  const mode = useApplyTheme();
  const route = useRoute();
  useShortcuts();
  useUnhandledRejectionToast();
  const { ready, error } = useDatabaseReady();
  useEffect(() => {
    document.title = `${TITLES[route]} · ${APP_NAME}`;
  }, [route]);
  const { body, inspector, bare } = page(route);
  return (
    <TooltipProvider>
      <AppShell
        route={route}
        title={TITLES[route]}
        description={DESCRIPTIONS[route]}
        inspector={inspector}
        bare={bare}
      >
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : ready ? (
          <ErrorBoundary key={route}>
            <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
              {body}
            </Suspense>
          </ErrorBoundary>
        ) : (
          <p className="text-sm text-muted-foreground">Preparing local database…</p>
        )}
      </AppShell>
      <Toaster
        theme={mode}
        position="bottom-right"
        mobileOffset={{ bottom: '4.5rem', left: '0.75rem', right: '0.75rem' }}
      />
      <PwaPrompt />
    </TooltipProvider>
  );
}
