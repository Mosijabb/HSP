/**
 * Camera controls for a Plotly 3-D Hansen scene: an oblique view and straight views onto
 * each pair of axes, a slow turntable spin (stops on any interaction) and a reset.
 */
import { useEffect, useState } from 'react';
import { Pause, RotateCcw, Rotate3d } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { CAMERA_PRESETS, type CameraPreset } from '@/charts/camera';
import { hasWebGL, relayoutChart } from '@/charts/plotUtils';
import { cn } from '@/lib/utils';

const VIEWS: { key: CameraPreset; label: string; hint: string }[] = [
  { key: 'iso', label: '3-D', hint: 'Oblique 3-D view' },
  { key: 'dp', label: 'δD·δP', hint: 'Look down the δH axis (δD–δP plane)' },
  { key: 'dh', label: 'δD·δH', hint: 'Look along the δP axis (δD–δH plane)' },
  { key: 'ph', label: 'δP·δH', hint: 'Look along the δD axis (δP–δH plane)' },
];

interface Eye {
  x: number;
  y: number;
  z: number;
}

function currentEye(gd: HTMLElement): Eye {
  const layout = (gd as HTMLElement & { layout?: { scene?: { camera?: { eye?: Eye } } } }).layout;
  return layout?.scene?.camera?.eye ?? (CAMERA_PRESETS.iso.eye as Eye);
}

export function Scene3DControls({ gd }: { gd: HTMLElement | null }) {
  const [view, setView] = useState<CameraPreset>('iso');
  const [spinning, setSpinning] = useState(false);

  const apply = (p: CameraPreset) => {
    if (!gd) return;
    setView(p);
    relayoutChart(gd, { 'scene.camera': structuredClone(CAMERA_PRESETS[p]) });
  };

  useEffect(() => {
    if (!spinning || !gd) return;
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      if (ts - last < 33) return;
      last = ts;
      const eye = currentEye(gd);
      const r = Math.hypot(eye.x, eye.y) || 1.9;
      const a = Math.atan2(eye.y, eye.x) + 0.01;
      relayoutChart(gd, {
        'scene.camera.eye': { x: r * Math.cos(a), y: r * Math.sin(a), z: eye.z },
      });
    };
    raf = requestAnimationFrame(tick);
    const stop = () => setSpinning(false);
    gd.addEventListener('pointerdown', stop);
    gd.addEventListener('wheel', stop, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      gd.removeEventListener('pointerdown', stop);
      gd.removeEventListener('wheel', stop);
    };
  }, [spinning, gd]);

  if (!hasWebGL()) return null;

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <div
        role="group"
        aria-label="Camera view"
        className="flex items-center gap-0.5 rounded-lg border bg-card/90 p-0.5 shadow-raised backdrop-blur"
      >
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            title={v.hint}
            aria-pressed={view === v.key}
            disabled={!gd}
            onClick={() => {
              setSpinning(false);
              apply(v.key);
            }}
            className={cn(
              'h-7 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              view === v.key && 'bg-primary text-primary-foreground hover:text-primary-foreground',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-0.5 rounded-lg border bg-card/90 p-0.5 shadow-raised backdrop-blur">
        <IconButton
          label={spinning ? 'Stop rotating' : 'Rotate the scene slowly'}
          aria-pressed={spinning}
          disabled={!gd}
          onClick={() => {
            if (!spinning && view !== 'iso') apply('iso');
            setSpinning((x) => !x);
          }}
        >
          {spinning ? <Pause aria-hidden /> : <Rotate3d aria-hidden />}
        </IconButton>
        <IconButton
          label="Reset view"
          disabled={!gd}
          onClick={() => {
            setSpinning(false);
            apply('iso');
          }}
        >
          <RotateCcw aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}
