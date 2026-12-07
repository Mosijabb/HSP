import { Star, X } from 'lucide-react';
import { classifyRED, raSquared, type Sphere } from '@/core';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { NativeSelect } from '@/components/NativeSelect';
import { NumberField } from '@/components/NumberField';
import { RED_LABEL } from '@/charts/colors';
import { saveSolvent } from '@/lib/db';
import { FLAG_DEFINITIONS } from '@/lib/defaultData';
import type { SolventRecord } from '@/lib/types';
import { useApp, type ColorBy } from '@/store/app';

const PROPS: { key: keyof SolventRecord; label: string; unit: string }[] = [
  { key: 'molarVolume', label: 'Molar volume', unit: 'cm³/mol' },
  { key: 'boilingPoint', label: 'Boiling point', unit: '°C' },
  { key: 'vaporPressure', label: 'Vapour pressure', unit: 'kPa' },
  { key: 'density', label: 'Density', unit: 'g/cm³' },
  { key: 'viscosity', label: 'Viscosity', unit: 'mPa·s' },
  { key: 'surfaceTension', label: 'Surface tension', unit: 'mN/m' },
];

export function SolventDetails({
  solvent,
  target,
  onClose,
}: {
  solvent: SolventRecord;
  target: Sphere & { name: string };
  onClose: () => void;
}) {
  const band = useApp((s) => s.borderlineBand);
  const ra = Math.sqrt(raSquared(solvent.hsp, target.center));
  const red = ra / target.r0;
  const cls = classifyRED(red, band);
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold break-words">{solvent.name}</h2>
          <p className="text-xs text-muted-foreground">
            {solvent.cas ? `CAS ${solvent.cas}` : 'No CAS'}{' '}
            {solvent.class ? `· ${solvent.class}` : ''}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={solvent.favorite ? 'Remove from favourites' : 'Add to favourites'}
          onClick={() =>
            saveSolvent({ ...solvent, favorite: !solvent.favorite, modified: solvent.modified })
          }
        >
          <Star
            className={solvent.favorite ? 'size-4 fill-current text-amber-500' : 'size-4'}
            aria-hidden
          />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={onClose}>
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-md border p-2 text-center">
        {(['δD', 'δP', 'δH'] as const).map((l, k) => (
          <div key={l}>
            <dt className="text-xs text-muted-foreground">{l}</dt>
            <dd className="font-mono text-sm tabular-nums">{solvent.hsp[k]!.toFixed(1)}</dd>
          </div>
        ))}
      </dl>
      <div className="rounded-md border p-2 text-sm">
        <p className="text-xs text-muted-foreground">Relative to {target.name}</p>
        <p className="font-mono tabular-nums">
          Ra {ra.toFixed(2)} MPa½ · RED {red.toFixed(3)}
        </p>
        <p className="text-xs">{RED_LABEL[cls]}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        {PROPS.filter((p) => solvent[p.key] !== undefined).map((p) => (
          <div key={p.key} className="contents">
            <dt className="text-muted-foreground">{p.label}</dt>
            <dd className="text-right font-mono tabular-nums">
              {String(solvent[p.key])}{' '}
              <span className="text-xs text-muted-foreground">{p.unit}</span>
            </dd>
          </div>
        ))}
      </dl>
      {solvent.flags.length ? (
        <div>
          <p className="mb-1 text-xs font-medium">Hazard / compliance flags</p>
          <ul className="flex flex-col gap-1">
            {solvent.flags.map((f) => (
              <li key={f} className="text-xs">
                <Badge variant="outline" className="mr-1 px-1 py-0 text-[10px]">
                  {f}
                </Badge>
                <span className="text-muted-foreground">{FLAG_DEFINITIONS[f] ?? 'User flag'}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Indicative only. Check the ECHA C&amp;L Inventory and the supplier SDS.
          </p>
        </div>
      ) : null}
      {solvent.source ? (
        <p className="text-xs">
          <span className="font-medium">Source: </span>
          {solvent.source}
        </p>
      ) : null}
      {solvent.isDefault ? (
        <p
          className={
            solvent.crossChecked
              ? 'text-xs text-muted-foreground'
              : 'text-xs text-amber-700 dark:text-amber-400'
          }
        >
          {solvent.crossChecked
            ? '✓ Cross-checked against an independent source.'
            : '⚠ Single source. Not independently cross-checked.'}
          {solvent.modified ? ' Edited by you.' : ''}
        </p>
      ) : null}
      {solvent.notes ? <p className="text-xs text-muted-foreground">{solvent.notes}</p> : null}
    </div>
  );
}

export function DisplaySettings({ showColorBy = true }: { showColorBy?: boolean }) {
  const s = useApp();
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-sm font-semibold">Display</h2>
      {showColorBy ? (
        <NativeSelect
          label="Colour points by"
          value={s.colorBy}
          onChange={(e) => s.set({ colorBy: e.target.value as ColorBy })}
        >
          <option value="class">Good / borderline / poor</option>
          <option value="red">RED (continuous)</option>
        </NativeSelect>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="scaled" className="text-sm">
          True Ra-scaled axes (2δD)
        </Label>
        <Switch
          id="scaled"
          checked={s.scaledView}
          onCheckedChange={(v) => s.set({ scaledView: v })}
        />
      </div>
      <p className="-mt-3 text-xs text-muted-foreground">
        Plotting 2δD makes Ra Euclidean, so the sphere looks round. On plain δD axes the sphere is
        an ellipsoid with semi-axis R0/2 along δD.
      </p>
      <div className="flex flex-col gap-2">
        <Label className="text-sm">Sphere opacity: {Math.round(s.sphereOpacity * 100)} %</Label>
        <Slider
          min={0}
          max={0.6}
          step={0.01}
          value={[s.sphereOpacity]}
          onValueChange={(v) => s.set({ sphereOpacity: v[0] ?? 0.15 })}
          aria-label="Sphere opacity"
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="labels" className="text-sm">
          Label good solvents (3-D, if ≤ 15)
        </Label>
        <Switch
          id="labels"
          checked={s.showLabels}
          onCheckedChange={(v) => s.set({ showLabels: v })}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="blends" className="text-sm">
          Show blends from Optimize
        </Label>
        <Switch
          id="blends"
          checked={s.showBlends}
          onCheckedChange={(v) => s.set({ showBlends: v })}
        />
      </div>
      <NumberField
        label="Borderline band ± around RED = 1"
        value={s.borderlineBand}
        min={0}
        max={0.5}
        step={0.01}
        hint="Default 1e-9 means exactly RED = 1. Use e.g. 0.05 for a visible borderline zone."
        onCommit={(v) => s.set({ borderlineBand: v })}
      />
      <NumberField
        label="Bars in RED chart"
        value={s.topN}
        min={3}
        max={60}
        step={1}
        onCommit={(v) => s.set({ topN: Math.round(v) })}
      />
    </div>
  );
}
