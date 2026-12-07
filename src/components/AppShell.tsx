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
  ShieldCheck,
  Sun,
  SunMoon,
  Target,
} from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { IconButton } from '@/components/IconButton';
import { Button } from '@/components/ui/button';
import { navigate, type Route } from '@/lib/router';
import { cn } from '@/lib/utils';
import { APP_VERSION } from '@/lib/version';
import { useApp, type ThemePref } from '@/store/app';

interface NavItem {
  route: Route;
  label: string;
  icon: typeof Atom;
  hint: string;
}

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Analyse',
    items: [
      { route: 'explore', label: 'Explore', icon: Atom, hint: 'Hansen space, rankings, compare' },
      { route: 'fit', label: 'Fit', icon: Target, hint: 'Fit a sphere to test results' },
      { route: 'optimize', label: 'Optimize', icon: FlaskConical, hint: 'Solvents and blends' },
    ],
  },
  {
    section: 'Data',
    items: [
      { route: 'library', label: 'Library', icon: Database, hint: 'Solvents and materials' },
      { route: 'projects', label: 'Projects', icon: FolderOpen, hint: 'Save and load workspaces' },
    ],
  },
  {
    section: 'Reference',
    items: [
      { route: 'about', label: 'About', icon: BookOpen, hint: 'Formulas, references, citation' },
    ],
  },
];

const THEME_NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_ICON: Record<ThemePref, typeof Sun> = { system: SunMoon, light: Sun, dark: Moon };

export function AppShell({
  route,
  title,
  description,
  inspector,
  children,
}: {
  route: Route;
  title: string;
  description?: string;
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
        className="chrome flex w-16 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:w-60"
      >
        <div className="flex h-16 items-center gap-3 px-4">
          <BrandMark />
          <div className="hidden min-w-0 md:block">
            <p className="truncate text-sm font-semibold tracking-tight text-sidebar-accent-foreground">
              HSP Optimizer
            </p>
            <p className="truncate text-[11px] text-sidebar-muted">Hansen solubility workbench</p>
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-2 pt-2 pb-4 md:px-3">
          {NAV.map(({ section, items }) => (
            <div key={section}>
              <p className="mb-1.5 hidden px-2.5 text-[10px] font-semibold tracking-[0.12em] text-sidebar-muted uppercase md:block">
                {section}
              </p>
              <ul className="flex flex-col gap-0.5">
                {items.map(({ route: r, label, icon: Icon, hint }) => {
                  const active = route === r;
                  return (
                    <li key={r}>
                      <a
                        href={`#/${r}`}
                        aria-current={active ? 'page' : undefined}
                        aria-label={label}
                        title={hint}
                        className={cn(
                          'group relative flex items-center justify-center gap-3 rounded-lg px-2.5 py-2 text-sm text-sidebar-foreground transition-colors duration-150 outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring md:justify-start',
                          active && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
                        )}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(r);
                        }}
                      >
                        {active ? (
                          <span
                            aria-hidden
                            className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-sidebar-primary"
                          />
                        ) : null}
                        <Icon
                          className={cn(
                            'size-[18px] shrink-0 text-sidebar-muted transition-colors group-hover:text-sidebar-accent-foreground',
                            active && 'text-sidebar-primary group-hover:text-sidebar-primary',
                          )}
                          aria-hidden
                        />
                        <span className="hidden md:inline">{label}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <div className="hidden border-t border-sidebar-border p-3 md:block">
          <div className="flex items-start gap-2.5 rounded-lg bg-sidebar-accent/60 p-2.5">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sidebar-primary" aria-hidden />
            <div className="min-w-0">
              <p className="text-xs font-medium text-sidebar-accent-foreground">Runs locally</p>
              <p className="text-[11px] leading-snug text-sidebar-muted">
                v{APP_VERSION} · your data stays in this browser
              </p>
            </div>
          </div>
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="chrome flex h-16 shrink-0 items-center gap-3 border-b bg-card/80 px-4 backdrop-blur md:px-6">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold tracking-tight md:text-lg">{title}</h1>
            {description ? (
              <p className="hidden truncate text-xs text-muted-foreground sm:block">
                {description}
              </p>
            ) : null}
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              variant={publication ? 'default' : 'outline'}
              size="sm"
              aria-pressed={publication}
              onClick={() => set({ publication: !publication })}
              title="Publication mode: white background, larger fonts, no chart toolbars"
            >
              <Printer className="size-4" aria-hidden />
              <span className="hidden sm:inline">Publication</span>
            </Button>
            <IconButton
              label={`Theme: ${theme}. Change theme`}
              onClick={() => set({ theme: THEME_NEXT[theme] })}
            >
              <ThemeIcon aria-hidden />
            </IconButton>
            {inspector ? (
              <IconButton
                label={inspectorOpen ? 'Hide inspector panel' : 'Show inspector panel'}
                onClick={() => set({ inspectorOpen: !inspectorOpen })}
                aria-expanded={inspectorOpen}
                aria-controls="inspector"
              >
                {inspectorOpen ? <PanelRightClose aria-hidden /> : <PanelRightOpen aria-hidden />}
              </IconButton>
            ) : null}
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <main id="main" className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6">
            {children}
          </main>
          {inspector && inspectorOpen ? (
            <aside
              id="inspector"
              aria-label="Inspector"
              className="chrome hidden w-80 shrink-0 overflow-y-auto border-l bg-card p-5 lg:block"
            >
              {inspector}
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}
