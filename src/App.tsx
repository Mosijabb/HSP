import { Suspense, useEffect, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppShell } from '@/components/AppShell';
import { PwaPrompt } from '@/components/PwaPrompt';
import { DisplaySettings, SolventDetails } from '@/components/Inspector';
import { useDatabaseReady, useMaterials, useSolvents, useTarget } from '@/hooks/useData';
import { navigate, ROUTES, useRoute, type Route } from '@/lib/router';
import { useApplyTheme } from '@/lib/theme';
import { useApp } from '@/store/app';
import { ExplorePage } from '@/pages/ExplorePage';
import { FitPage } from '@/pages/FitPage';
import { OptimizePage } from '@/pages/OptimizePage';
import { LibraryPage } from '@/pages/LibraryPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { AboutPage } from '@/pages/AboutPage';
import { FitHelp, OptimizeHelp } from '@/components/HelpPanels';

const TITLES: Record<Route, string> = {
  explore: 'Explore',
  fit: 'Fit a solubility sphere',
  optimize: 'Optimize solvents and blends',
  library: 'Library',
  projects: 'Projects',
  about: 'About',
};

function ExploreInspector() {
  const solvents = useSolvents();
  const materials = useMaterials();
  const target = useTarget(materials);
  const selectedId = useApp((s) => s.selectedId);
  const select = useApp((s) => s.select);
  const selected = solvents?.find((s) => s.id === selectedId);
  return (
    <div className="flex flex-col gap-6">
      {selected ? (
        <SolventDetails solvent={selected} target={target} onClose={() => select(null)} />
      ) : (
        <p className="text-xs text-muted-foreground">
          Click a point or a table row to see a solvent's details.
        </p>
      )}
      <DisplaySettings />
    </div>
  );
}

function page(route: Route): { body: ReactNode; inspector?: ReactNode } {
  switch (route) {
    case 'explore':
      return { body: <ExplorePage />, inspector: <ExploreInspector /> };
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
  const { body, inspector } = page(route);
  return (
    <TooltipProvider>
      <AppShell route={route} title={TITLES[route]} inspector={inspector}>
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
      <Toaster theme={mode} position="bottom-right" />
      <PwaPrompt />
    </TooltipProvider>
  );
}
