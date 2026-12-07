import type { ReactNode } from 'react';
import {
  Atom,
  BookOpen,
  Database,
  FlaskConical,
  FolderOpen,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Printer,
  Sun,
  SunMoon,
  Target,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { navigate, type Route } from '@/lib/router';
import { cn } from '@/lib/utils';
import { APP_NAME, APP_VERSION } from '@/lib/version';
import { useApp, type ThemePref } from '@/store/app';

const NAV: { route: Route; label: string; icon: typeof Atom; hint: string }[] = [
  { route: 'explore', label: 'Explore', icon: Atom, hint: 'Hansen space, rankings, compare' },
  { route: 'fit', label: 'Fit', icon: Target, hint: 'Fit a sphere to test results' },
  { route: 'optimize', label: 'Optimize', icon: FlaskConical, hint: 'Solvents and blends' },
  { route: 'library', label: 'Library', icon: Database, hint: 'Solvents and materials' },
  { route: 'projects', label: 'Projects', icon: FolderOpen, hint: 'Save and load workspaces' },
  { route: 'about', label: 'About', icon: BookOpen, hint: 'Formulas, references, citation' },
];

const THEME_NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_ICON: Record<ThemePref, typeof Sun> = { system: SunMoon, light: Sun, dark: Moon };

export function AppShell({
  route,
  title,
  inspector,
  children,
}: {
  route: Route;
  title: string;
  inspector?: ReactNode;
  children: ReactNode;
}) {
  const theme = useApp((s) => s.theme);
  const publication = useApp((s) => s.publication);
  const inspectorOpen = useApp((s) => s.inspectorOpen);
  const set = useApp((s) => s.set);
  const ThemeIcon = THEME_ICON[theme];

  return (
    <div
      className={cn(
        'flex h-dvh w-full overflow-hidden bg-background text-foreground',
        publication && 'publication',
      )}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <nav
        aria-label="Main"
        className="chrome flex w-14 shrink-0 flex-col border-r bg-sidebar md:w-52"
      >
        <div className="flex h-12 items-center gap-2 border-b px-3">
          <span
            aria-hidden
            className="grid size-7 place-items-center rounded-md bg-primary text-xs font-bold text-primary-foreground"
          >
            δ
          </span>
          <span className="hidden truncate text-sm font-semibold md:inline">{APP_NAME}</span>
        </div>
        <ul className="flex flex-1 flex-col gap-0.5 p-2">
          {NAV.map(({ route: r, label, icon: Icon, hint }) => (
            <li key={r}>
              <a
                href={`#/${r}`}
                aria-current={route === r ? 'page' : undefined}
                title={hint}
                className={cn(
                  'flex items-center gap-3 rounded-md px-2 py-2 text-sm text-sidebar-foreground/80 outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring',
                  route === r && 'bg-sidebar-accent font-medium text-sidebar-foreground',
                )}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(r);
                }}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className="hidden md:inline">{label}</span>
              </a>
            </li>
          ))}
        </ul>
        <p className="hidden px-3 pb-3 text-[11px] text-muted-foreground md:block">
          v{APP_VERSION} · data stays in your browser
        </p>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="chrome flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <h1 className="truncate text-base font-semibold">{title}</h1>
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant={publication ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={publication}
              onClick={() => set({ publication: !publication })}
              title="Publication mode: white background, larger fonts, no chart toolbars"
            >
              <Printer className="size-4" aria-hidden />
              <span className="hidden sm:inline">Publication</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => set({ theme: THEME_NEXT[theme] })}
              title={`Theme: ${theme} (click to change)`}
              aria-label={`Theme: ${theme}. Change theme`}
            >
              <ThemeIcon className="size-4" aria-hidden />
            </Button>
            {inspector ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => set({ inspectorOpen: !inspectorOpen })}
                aria-expanded={inspectorOpen}
                aria-controls="inspector"
                title="Toggle inspector panel"
              >
                {inspectorOpen ? (
                  <PanelRightClose className="size-4" aria-hidden />
                ) : (
                  <PanelRightOpen className="size-4" aria-hidden />
                )}
              </Button>
            ) : null}
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <main id="main" className="min-w-0 flex-1 overflow-y-auto p-4">
            {children}
          </main>
          {inspector && inspectorOpen ? (
            <aside
              id="inspector"
              aria-label="Inspector"
              className="chrome hidden w-80 shrink-0 overflow-y-auto border-l bg-card p-4 lg:block"
            >
              {inspector}
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}
