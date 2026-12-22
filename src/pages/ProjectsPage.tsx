/**
 * Projects: save/load the whole workspace in the browser (IndexedDB) or as a single JSON
 * file; one-click PDF report (spec §6.5, §7).
 */
import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, FolderOpen, Save, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/ChartCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { db } from '@/lib/db';
import { downloadJSON, readFileText } from '@/lib/download';
import { parseProject, projectFileName, restoreWorkspace, snapshotWorkspace } from '@/lib/project';
import type { WorkspaceSnapshot } from '@/lib/types';
import { ReportButton } from '@/report/ReportButton';
import { DEFAULT_OPTIMIZE, useApp } from '@/store/app';
import { sanitizeUiState } from '@/store/sanitize';

const UI_KEYS = [
  'target',
  'manual',
  'opt',
  'fitRows',
  'fitName',
  'fitObjective',
  'fitSeed',
  'scaledView',
  'colorBy',
  'borderlineBand',
  'compareIds',
] as const;

function withUi(snap: WorkspaceSnapshot): WorkspaceSnapshot {
  const st = useApp.getState();
  const ui: Record<string, unknown> = {};
  for (const k of UI_KEYS) ui[k] = st[k];
  return { ...snap, settings: { ...snap.settings, ui } };
}

/**
 * Restores a workspace and the UI state stored with it. The `ui` block comes from a file,
 * so it is sanitised field by field; invalid fields keep their current value.
 * @returns the UI keys that were ignored because they were malformed.
 */
async function applySnapshot(snap: WorkspaceSnapshot): Promise<string[]> {
  await restoreWorkspace(snap);
  const { patch, dropped } = sanitizeUiState(snap.settings.ui, DEFAULT_OPTIMIZE, UI_KEYS);
  if (Object.keys(patch).length || dropped.length) {
    useApp.setState({
      ...patch,
      fitResult: null,
      optResults: null,
      selResults: null,
      selectedBlendKey: null,
      selectedId: null,
    });
  }
  return dropped;
}

export function ProjectsPage() {
  const projects = useLiveQuery(() => db.projects.orderBy('savedAt').reverse().toArray(), []);
  const [name, setName] = useState('');
  const [pending, setPending] = useState<{ snap: WorkspaceSnapshot; label: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const saveInBrowser = async () => {
    const label = name.trim() || `Project ${new Date().toLocaleString()}`;
    try {
      const snap = withUi(await snapshotWorkspace());
      await db.projects.put({
        id: `p:${Date.now().toString(36)}`,
        name: label,
        savedAt: Date.now(),
        data: snap,
      });
      setName('');
      toast.success(`Saved "${label}" in this browser.`);
    } catch (e) {
      toast.error(
        `Could not save in this browser (storage full or blocked?). Download the file instead. ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  };

  const exportFile = async (label = name.trim() || 'workspace') => {
    downloadJSON(projectFileName(label), withUi(await snapshotWorkspace()));
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const snap = parseProject(await readFileText(file));
      setPending({ snap, label: file.name });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <section aria-label="Save workspace" className="panel p-4">
          <h2 className="mb-1 text-sm font-semibold">Save the current workspace</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            A workspace holds every solvent (including your edits), material, test set and
            immiscible pair, plus the current target and optimizer settings. It is stored only in
            this browser, or in a file you download.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Project name"
              placeholder="Project name"
              className="h-8 w-full sm:w-64"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button size="sm" onClick={saveInBrowser}>
              <Save className="size-4" aria-hidden /> Save in browser
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportFile()}>
              <Download className="size-4" aria-hidden /> Download .hsp.json
            </Button>
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" aria-hidden /> Open project file…
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => importFile(e.target.files?.[0])}
            />
          </div>
        </section>

        {pending ? (
          <section
            role="alert"
            className="rounded-lg border border-amber-500/50 bg-amber-50 p-3 text-sm dark:bg-amber-950"
          >
            <p className="mb-2">
              Load <strong>{pending.label}</strong> (saved {pending.snap.savedAt}, app v
              {pending.snap.appVersion}): {pending.snap.solvents.length} solvents,{' '}
              {pending.snap.materials.length} materials, {pending.snap.testSets.length} test sets?
              This <strong>replaces</strong> the current workspace. Download it first if you want to
              keep it.
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    const dropped = await applySnapshot(pending.snap);
                    toast.success(`Loaded ${pending.label}.`);
                    if (dropped.length)
                      toast.warning(`Ignored invalid view settings: ${dropped.join(', ')}.`);
                    setPending(null);
                  } catch (e) {
                    toast.error(
                      `Could not load the project; the workspace was not changed. ${e instanceof Error ? e.message : String(e)}`,
                    );
                  }
                }}
              >
                Replace workspace
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                Cancel
              </Button>
            </div>
          </section>
        ) : null}

        <section aria-label="Saved projects" className="panel">
          <h2 className="border-b px-3 py-2 text-sm font-semibold">Saved in this browser</h2>
          {!projects?.length ? (
            <EmptyState title="No saved projects yet" icon={<FolderOpen />}>
              Save a snapshot before a big change, or keep one per material or study.
            </EmptyState>
          ) : (
            <ul className="divide-y">
              {projects.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(p.savedAt).toLocaleString()} · {p.data.solvents.length} solvents ·{' '}
                      {p.data.materials.length} materials · {p.data.testSets.length} test sets
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPending({ snap: p.data, label: p.name })}
                  >
                    <FolderOpen className="size-4" aria-hidden /> Load
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => downloadJSON(projectFileName(p.name), p.data)}
                  >
                    <Download className="size-4" aria-hidden /> File
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete project ${p.name}`}
                    onClick={async () => {
                      await db.projects.delete(p.id);
                      toast.success(`Deleted "${p.name}".`, {
                        action: { label: 'Undo', onClick: () => void db.projects.put(p) },
                      });
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section aria-label="Report" className="panel p-4">
        <h2 className="mb-1 text-sm font-semibold">PDF report</h2>
        <p className="text-xs text-muted-foreground">
          A summary of the current Explore target, ready to print or send:
        </p>
        <ul className="my-3 list-disc space-y-1 pl-4 text-xs text-muted-foreground marker:text-primary">
          <li>the material and its sphere</li>
          <li>the 15 best solvents, with hazard flags</li>
          <li>the 3-D, 2-D and RED figures</li>
          <li>fit quality, if you fitted this sphere in this session</li>
          <li>the best blends, if you optimized for this target</li>
        </ul>
        <ReportButton size="default" />
      </section>
    </div>
  );
}
