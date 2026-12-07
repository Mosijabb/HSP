import { NativeSelect } from '@/components/NativeSelect';
import { NumberField } from '@/components/NumberField';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { MaterialRecord } from '@/lib/types';
import { useApp } from '@/store/app';

/** Choose a stored material, or enter a sphere (δD, δP, δH, R0) by hand. */
export function TargetPicker({ materials }: { materials: MaterialRecord[] }) {
  const target = useApp((s) => s.target);
  const manual = useApp((s) => s.manual);
  const set = useApp((s) => s.set);
  const value =
    target.kind === 'material' && materials.some((m) => m.id === target.id)
      ? target.id
      : '__manual';

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-52">
        <NativeSelect
          label="Material / target sphere"
          value={value}
          onChange={(e) =>
            set({
              target:
                e.target.value === '__manual'
                  ? { kind: 'manual' }
                  : { kind: 'material', id: e.target.value },
            })
          }
        >
          <option value="__manual">Manual sphere…</option>
          {materials.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      {value === '__manual' ? (
        <>
          <div className="flex w-36 flex-col gap-1">
            <Label htmlFor="manual-name" className="text-xs text-muted-foreground">
              Name
            </Label>
            <Input
              id="manual-name"
              className="h-8 text-sm"
              value={manual.name}
              onChange={(e) => set({ manual: { ...manual, name: e.target.value } })}
            />
          </div>
          {(['δD', 'δP', 'δH'] as const).map((l, k) => (
            <NumberField
              key={l}
              className="w-[5.5rem]"
              label={l}
              unit="MPa½"
              min={0}
              max={100}
              value={manual.hsp[k]!}
              onCommit={(v) => {
                const hsp = [...manual.hsp] as [number, number, number];
                hsp[k] = v;
                set({ manual: { ...manual, hsp } });
              }}
            />
          ))}
          <NumberField
            className="w-[5.5rem]"
            label="R0"
            unit="MPa½"
            gt={0}
            max={100}
            value={manual.r0}
            onCommit={(v) => set({ manual: { ...manual, r0: v } })}
          />
        </>
      ) : null}
    </div>
  );
}
