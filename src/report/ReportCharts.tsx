/**
 * Renders the Explore figures off-screen in publication style, rasterises them to PNG
 * and hands the images to the PDF builder. The same chart components are used, so the
 * report figures match the screen.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { chartTokens } from '@/charts/colors';
import { HansenSpace3D, type PointDatum, type SphereOverlay } from '@/charts/HansenSpace3D';
import { chartToDataURL } from '@/charts/plotUtils';
import { Projections2D } from '@/charts/Projections2D';
import { RedBarChart } from '@/charts/RedBarChart';
import type { ReportImage } from './pdf';

interface Props {
  points: PointDatum[];
  sphere: SphereOverlay;
  scaled: boolean;
  topN: number;
  onReady: (images: ReportImage[]) => void;
  onError: (e: Error) => void;
}

const SIZES = {
  space3d: { w: 900, h: 720, title: 'Figure 1. Hansen space (3-D)' },
  proj: { w: 1500, h: 560, title: 'Figure 2. 2-D projections' },
  red: { w: 900, h: 720, title: 'Figure 3. RED of the best solvents' },
} as const;
type Key = keyof typeof SIZES;

export function ReportCharts({ points, sphere, scaled, topN, onReady, onError }: Props) {
  const t = useMemo(() => chartTokens('light', true), []);
  const divs = useRef<Partial<Record<Key, HTMLElement>>>({});
  const done = useRef(false);
  const spheres = useMemo(() => [{ ...sphere, color: t.sphere }], [sphere, t]);

  const tryFinish = useCallback(() => {
    const d = divs.current;
    if (done.current || !d.space3d || !d.proj || !d.red) return;
    done.current = true;
    setTimeout(async () => {
      try {
        const images: ReportImage[] = [];
        for (const k of ['space3d', 'proj', 'red'] as const) {
          const s = SIZES[k];
          images.push({
            title: s.title,
            dataUrl: await chartToDataURL(d[k]!, s.w, s.h),
            aspect: s.w / s.h,
          });
        }
        onReady(images);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }, 400);
  }, [onReady, onError]);
  const onSpace = useCallback(
    (gd: HTMLElement) => {
      divs.current.space3d = gd;
      tryFinish();
    },
    [tryFinish],
  );
  const onProj = useCallback(
    (gd: HTMLElement) => {
      divs.current.proj = gd;
      tryFinish();
    },
    [tryFinish],
  );
  const onRed = useCallback(
    (gd: HTMLElement) => {
      divs.current.red = gd;
      tryFinish();
    },
    [tryFinish],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!done.current) onError(new Error('Timed out while rendering the figures.'));
    }, 30000);
    return () => clearTimeout(timer);
  }, [onError]);

  return (
    <div aria-hidden style={{ position: 'fixed', left: -20000, top: 0, pointerEvents: 'none' }}>
      <div style={{ width: SIZES.space3d.w, height: SIZES.space3d.h }}>
        <HansenSpace3D
          points={points}
          spheres={spheres}
          scaled={scaled}
          colorBy="class"
          sphereOpacity={0.15}
          showLabels
          hoveredId={null}
          selectedId={null}
          tokens={t}
          publication
          onGraphDiv={onSpace}
        />
      </div>
      <div style={{ width: SIZES.proj.w, height: SIZES.proj.h }}>
        <Projections2D
          points={points}
          spheres={spheres}
          scaled={scaled}
          colorBy="class"
          hoveredId={null}
          selectedId={null}
          tokens={t}
          publication
          onGraphDiv={onProj}
        />
      </div>
      <div style={{ width: SIZES.red.w, height: SIZES.red.h }}>
        <RedBarChart
          points={points}
          topN={topN}
          hoveredId={null}
          selectedId={null}
          tokens={t}
          publication
          onGraphDiv={onRed}
        />
      </div>
    </div>
  );
}
