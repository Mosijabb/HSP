/**
 * The Hansen-space quad view (as in HSPiP): the 3-D scene with its three 2-D planes.
 *
 * The planes are the walls of the 3-D box: hovering a plane lights the matching wall in the
 * 3-D scene, and its "face" button turns the camera square onto it. Hover and selection are
 * linked across all four views, and the framing ("focus on sphere" / "show all") is shared.
 *
 * Layout follows the quad's own width: planes in a column beside the scene when there is
 * room (the height then comes from `--quad-h`), otherwise in a row (or a stack) below.
 */
import { memo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Atom, Download, FileImage, ScanEye } from 'lucide-react';
import { toast } from 'sonner';
import { planeAxisLabel, PLANES, type Plane } from './geometry';
import { HansenSpace3D, type HansenSpaceProps, type SceneControl } from './HansenSpace3D';
import { ProjectionPlane } from './ProjectionPlane';
import { exportChart } from './plotUtils';
import type { Framing, ViewPreset } from './scene3d';
import { ChartCard } from '@/components/ChartCard';
import { IconButton } from '@/components/IconButton';
import { cn } from '@/lib/utils';

/** HSPiP's order: the δP–δH plane carries the most information, so it comes first. */
const PLANE_ORDER: Plane[] = ['PH', 'DH', 'DP'];
/** Each plane is the wall normal to the remaining axis; the preset looks straight at it. */
const PLANE_WALL: Record<Plane, { axis: 0 | 1 | 2; preset: ViewPreset; along: string }> = {
  PH: { axis: 0, preset: 'ph', along: 'δD' },
  DH: { axis: 1, preset: 'dh', along: 'δP' },
  DP: { axis: 2, preset: 'dp', along: 'δH' },
};

export interface HansenQuadProps extends Omit<HansenSpaceProps, 'onGraphDiv' | 'controlRef'> {
  title: string;
  subtitle?: ReactNode;
  filename: string;
  className?: string;
  /** Height of the side-by-side layout (any CSS length). */
  height?: string;
}

function PlanePanel({
  plane,
  scaled,
  filename,
  onFace,
  onEnter,
  children,
}: {
  plane: Plane;
  scaled: boolean;
  filename: string;
  onFace: () => void;
  onEnter: (p: Plane | null) => void;
  children: (onGd: (gd: HTMLElement) => void) => ReactNode;
}) {
  const [gd, setGd] = useState<HTMLElement | null>(null);
  const { x, y } = PLANES[plane];
  const label = `${planeAxisLabel(x, scaled)} × ${planeAxisLabel(y, scaled)}`;
  const doExport = async (format: 'png' | 'svg') => {
    if (!gd) return;
    try {
      await exportChart(gd, format, `${filename}_${plane}`);
    } catch (e) {
      toast.error(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  return (
    <section
      aria-label={`${label} plane`}
      className="group/plane panel relative h-full min-h-0 overflow-hidden"
      onPointerEnter={() => onEnter(plane)}
      onPointerLeave={() => onEnter(null)}
      onFocus={() => onEnter(plane)}
      onBlur={() => onEnter(null)}
    >
      <div className="h-full w-full">{children(setGd)}</div>
      <div className="chrome absolute top-1 right-1 flex items-center gap-0.5 rounded-md bg-card/85 opacity-70 backdrop-blur-sm transition-opacity duration-150 group-hover/plane:opacity-100 focus-within:opacity-100">
        <IconButton
          label={`Face the ${label} wall in 3-D (looks along ${PLANE_WALL[plane].along})`}
          size="icon-xs"
          onClick={onFace}
        >
          <ScanEye aria-hidden />
        </IconButton>
        <IconButton
          label="Export PNG (2× resolution)"
          size="icon-xs"
          disabled={!gd}
          onClick={() => doExport('png')}
        >
          <FileImage aria-hidden />
        </IconButton>
        <IconButton
          label="Export SVG"
          size="icon-xs"
          disabled={!gd}
          onClick={() => doExport('svg')}
        >
          <Download aria-hidden />
        </IconButton>
      </div>
    </section>
  );
}

function HansenQuadImpl({
  title,
  subtitle,
  filename,
  className,
  height = 'min(44rem, 80dvh)',
  ...scene
}: HansenQuadProps) {
  const [framing, setFraming] = useState<Framing>('focus');
  const [wall, setWall] = useState<Plane | null>(null);
  const control = useRef<SceneControl | null>(null);
  const face = (p: Plane) => control.current?.face(PLANE_WALL[p].preset);
  const planeColorBy = scene.colorBy;

  return (
    <div
      className={cn('@container/quad', className)}
      style={{ '--quad-h': height } as CSSProperties}
    >
      <div className="grid grid-cols-1 gap-3 @[56rem]/quad:h-(--quad-h) @[56rem]/quad:grid-cols-[minmax(0,1fr)_minmax(17rem,22rem)]">
        <ChartCard
          className="h-[min(36rem,78dvh)] shadow-raised @[56rem]/quad:h-auto"
          bodyClassName="flex-1 p-0"
          icon={<Atom />}
          title={title}
          subtitle={subtitle}
          filename={filename}
          expandable
        >
          {(onGd) => (
            <HansenSpace3D
              {...scene}
              framing={framing}
              onFramingChange={setFraming}
              highlightWall={wall ? PLANE_WALL[wall].axis : null}
              controlRef={control}
              onGraphDiv={onGd}
            />
          )}
        </ChartCard>
        <div className="grid min-h-0 grid-cols-1 gap-3 @xl/quad:grid-cols-3 @[56rem]/quad:grid-cols-1 @[56rem]/quad:grid-rows-3">
          {PLANE_ORDER.map((plane) => (
            <div key={plane} className="h-64 min-h-0 @[56rem]/quad:h-auto">
              <PlanePanel
                plane={plane}
                scaled={scene.scaled}
                filename={`${filename}_plane`}
                onFace={() => face(plane)}
                onEnter={setWall}
              >
                {(onGd) => (
                  <ProjectionPlane
                    plane={plane}
                    points={scene.points}
                    spheres={scene.spheres}
                    scaled={scene.scaled}
                    colorBy={planeColorBy}
                    {...(scene.groups ? { groups: scene.groups } : {})}
                    {...(scene.blends ? { blends: scene.blends } : {})}
                    {...(scene.ringIds ? { ringIds: scene.ringIds } : {})}
                    framing={framing}
                    hoveredId={scene.hoveredId}
                    selectedId={scene.selectedId}
                    tokens={scene.tokens}
                    publication={scene.publication}
                    {...(scene.onHover ? { onHover: scene.onHover } : {})}
                    {...(scene.onSelect ? { onSelect: scene.onSelect } : {})}
                    onGraphDiv={onGd}
                  />
                )}
              </PlanePanel>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const HansenQuad = memo(HansenQuadImpl);
