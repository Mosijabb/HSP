import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** localStorage key of the persisted UI state (see src/store/app.ts). */
const UI_STORAGE_KEY = 'hsp-ui';

/**
 * Catches render errors in a page so that one bad value shows a message with a way out
 * instead of a blank screen. The library, materials and projects in IndexedDB are never
 * touched; "Reset view settings" only clears the persisted UI state.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Page crashed:', error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="flex max-w-2xl flex-col gap-3 rounded-lg border p-4 text-sm">
        <h2 className="font-semibold">This page hit an error.</h2>
        <p className="text-muted-foreground">
          Your solvents, materials and saved projects are stored separately and are not affected. If
          the error comes back after reloading, reset the view settings (target, optimizer and
          display options).
        </p>
        <pre className="overflow-auto rounded bg-muted p-2 text-xs whitespace-pre-wrap">
          {error.message}
        </pre>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              try {
                localStorage.removeItem(UI_STORAGE_KEY);
              } catch {
                /* storage unavailable: nothing to reset */
              }
              window.location.reload();
            }}
          >
            Reset view settings and reload
          </Button>
        </div>
      </div>
    );
  }
}
