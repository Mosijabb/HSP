import { useEffect, useRef, type ReactNode } from 'react';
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
import { BrandMark } from '@/components/BrandMark';
import { IconButton } from '@/components/IconButton';
import { useMediaQuery } from '@/hooks/useMediaQuery';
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

/** Groups are separated by a thin rule: analysis, data, reference. */
const NAV: NavItem[][] = [
  [
    { route: 'explore', label: 'Explore', icon: Atom, hint: 'Hansen space, rankings, compare' },
    { route: 'fit', label: 'Fit', icon: Target, hint: 'Fit a sphere to test results' },
    { route: 'optimize', label: 'Optimize', icon: FlaskConical, hint: 'Solvents and blends' },
  ],
  [
    { route: 'library', label: 'Library', icon: Database, hint: 'Solvents and materials' },
    { route: 'projects', label: 'Projects', icon: FolderOpen, hint: 'Save and load workspaces' },
  ],
  [{ route: 'about', label: 'About', icon: BookOpen, hint: 'Formulas, references, citation' }],
];

const THEME_NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_ICON: Record<ThemePref, typeof Sun> = { system: SunMoon, light: Sun, dark: Moon };

const barButton =
  'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-sidebar-foreground transition-colors duration-150 outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring';

export function AppShell({
  route,
  title,
  description,
  inspector,
  bare,
  children,
}: {
  route: Route;
  title: string;
  description?: string;
  inspector?: ReactNode;
  /** The page draws its own header (the title stays available to screen readers). */
  bare?: boolean;
  children: ReactNode;
}) {
  const theme = useApp((s) => s.theme);
  const publication = useApp((s) => s.publication);
  const inspectorOpen = useApp((s) => s.inspectorOpen);
  const set = useApp((s) => s.set);
  const ThemeIcon = THEME_ICON[theme];
  // The side panel needs room; on narrow screens its content follows the page instead.
  const wide = useMediaQuery('(min-width: 64rem)');
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [route]);

  return (
    <div
      className={cn(
        'flex h-dvh w-full flex-col overflow-clip bg-background text-foreground',
        publication && 'publication',
      )}
    >
      <a
        href="#main"
        onClick={(e) => {
          // the URL hash is the router's, so move focus without changing it
          e.preventDefault();
          mainRef.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-sidebar-border bg-sidebar px-2 text-sidebar-foreground sm:gap-4 sm:px-3">
        <a
          href="#/explore"
          className="flex shrink-0 items-center gap-2.5 rounded-md pr-1 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          onClick={(e) => {
            e.preventDefault();
            navigate('explore');
          }}
          aria-label="HSP Optimizer, home"
        >
          <BrandMark />
          <span className="leading-none md:hidden lg:block">
            <span className="block text-[13px] font-semibold tracking-tight text-sidebar-accent-foreground">
              HSP Optimizer
            </span>
            <span className="mt-0.5 block font-mono text-[10px] tracking-wide text-sidebar-muted">
              Hansen solubility · v{APP_VERSION}
            </span>
          </span>
        </a>
        <nav
          aria-label="Main"
          className="chrome -my-px hidden h-12 min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] md:flex"
        >
          {NAV.map((group, gi) => (
            <ul
              key={gi}
              className={cn(
                'flex items-stretch',
                gi > 0 && 'ml-1 border-l border-sidebar-border pl-1 sm:ml-2 sm:pl-2',
              )}
            >
              {group.map(({ route: r, label, icon: Icon, hint }) => {
                const active = route === r;
                return (
                  <li key={r} className="flex">
                    <a
                      href={`#/${r}`}
                      aria-current={active ? 'page' : undefined}
                      aria-label={label}
                      title={hint}
                      className={cn(
                        'group relative my-2 flex items-center gap-2 rounded-md px-2 text-[13px] whitespace-nowrap text-sidebar-foreground transition-colors duration-150 outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring sm:px-2.5',
                        active && 'font-medium text-sidebar-accent-foreground',
                      )}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(r);
                      }}
                    >
                      <Icon
                        className={cn(
                          'size-4 shrink-0 text-sidebar-muted transition-colors group-hover:text-sidebar-accent-foreground',
                          active && 'text-sidebar-primary group-hover:text-sidebar-primary',
                        )}
                        aria-hidden
                      />
                      <span>{label}</span>
                      {active ? (
                        <span
                          aria-hidden
                          className="absolute inset-x-2 -bottom-2 h-0.5 rounded-full bg-sidebar-primary"
                        />
                      ) : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            className={cn(
              barButton,
              publication &&
                'bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary hover:text-sidebar-primary-foreground',
            )}
            aria-pressed={publication}
            onClick={() => set({ publication: !publication })}
            title="Publication mode: white background, larger fonts, no chart toolbars"
          >
            <Printer className="size-4" aria-hidden />
            <span className="hidden sm:inline">Publication</span>
          </button>
          <IconButton
            label={`Theme: ${theme}. Change theme`}
            className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            onClick={() => set({ theme: THEME_NEXT[theme] })}
          >
            <ThemeIcon aria-hidden />
          </IconButton>
          {inspector ? (
            <IconButton
              label={inspectorOpen ? 'Hide side panel' : 'Show side panel'}
              className="hidden text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-accent-foreground lg:inline-flex dark:hover:bg-sidebar-accent"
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
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="relative min-w-0 flex-1 overflow-x-clip overflow-y-auto outline-none"
        >
          {bare ? (
            <h1 className="sr-only">{title}</h1>
          ) : (
            <div className="mx-auto w-full max-w-[1400px] px-4 pt-5 pb-1 md:px-6 md:pt-6">
              <h1 className="text-xl font-semibold tracking-tight text-balance">{title}</h1>
              {description ? (
                <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
              ) : null}
            </div>
          )}
          <div
            className={cn(
              bare ? 'p-3 md:p-4' : 'mx-auto w-full max-w-[1400px] px-4 pt-4 pb-6 md:px-6',
            )}
          >
            {children}
            {inspector && !wide ? (
              <details className="chrome panel mt-4">
                <summary className="px-4 py-3 text-sm font-semibold">
                  How it works and display settings
                </summary>
                <div className="border-t p-4">{inspector}</div>
              </details>
            ) : null}
          </div>
        </main>
        {inspector && inspectorOpen && wide ? (
          <aside
            id="inspector"
            aria-label="Side panel"
            className="chrome w-80 shrink-0 overflow-y-auto border-l bg-card p-5"
          >
            {inspector}
          </aside>
        ) : null}
      </div>

      {/* phones: labelled tab bar within thumb reach */}
      <nav
        aria-label="Main"
        className="chrome shrink-0 border-t border-sidebar-border bg-sidebar md:hidden"
      >
        <ul className="grid grid-cols-6">
          {NAV.flat().map(({ route: r, label, icon: Icon }) => {
            const active = route === r;
            return (
              <li key={r}>
                <a
                  href={`#/${r}`}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-14 flex-col items-center justify-center gap-1 text-[11px] text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset',
                    active && 'font-medium text-sidebar-primary',
                  )}
                >
                  <Icon className="size-5" aria-hidden />
                  {label}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
