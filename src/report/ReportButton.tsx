import { useCallback, useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { classifyRED, raSquared } from '@/core';
import { Button } from '@/components/ui/button';
import type { PointDatum } from '@/charts/HansenSpace3D';
import { useMaterials, useSolvents, useTarget } from '@/hooks/useData';
import { downloadBlob } from '@/lib/download';
import { useApp } from '@/store/app';
import { buildReportPDF, type ReportImage } from './pdf';
import { ReportCharts } from './ReportCharts';

/**
 * One-click PDF report for the current Explore target. The report includes the last fit
 * and the last blend search when they belong to the same target.
 */
export function ReportButton({ size = 'sm' }: { size?: 'sm' | 'default' }) {
  const solvents = useSolvents();
  const materials = useMaterials();
  const target = useTarget(materials);
  const s = useApp();
  const [rendering, setRendering] = useState<{ points: PointDatum[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const start = () => {
    if (!solvents?.length) {
      toast.error('The solvent library is empty.');
      return;
    }
    setBusy(true);
    const points: PointDatum[] = solvents
      .map((sv) => {
        const ra = Math.sqrt(raSquared(sv.hsp, target.center));
        const red = ra / target.r0;
        return {
          id: sv.id,
          name: sv.name,
          hsp: sv.hsp,
          ra,
          red,
          cls: classifyRED(red, s.borderlineBand),
        };
      })
      .sort((a, b) => a.red! - b.red!);
    setRendering({ points });
  };

  const onReady = useCallback(
    async (images: ReportImage[]) => {
      try {
        const st = useApp.getState();
        const material = materials?.find((m) => m.id === target.materialId);
        const sameTarget = (h: readonly number[], r0: number) =>
          h.every((v, i) => Math.abs(v - target.center[i]!) < 1e-9) &&
          Math.abs(r0 - target.r0) < 1e-9;
        const fit =
          st.fitResult && sameTarget(st.fitResult.center, st.fitResult.r0)
            ? { result: st.fitResult, testSetName: st.fitName }
            : undefined;
        const blends =
          st.optResults && sameTarget(st.optResults.target, st.optResults.r0)
            ? {
                results: st.optResults.results.slice(0, 15),
                temperature: st.optResults.temperature,
              }
            : undefined;
        const ranked = (solvents ?? [])
          .map((sv) => {
            const ra = Math.sqrt(raSquared(sv.hsp, target.center));
            return {
              name: sv.name,
              hsp: sv.hsp,
              ra,
              red: ra / target.r0,
              flags: sv.flags,
              ...(sv.cas ? { cas: sv.cas } : {}),
              ...(sv.boilingPoint !== undefined ? { bp: sv.boilingPoint } : {}),
            };
          })
          .sort((a, b) => a.ra - b.ra)
          .slice(0, 15);
        const blob = await buildReportPDF({
          material: {
            name: target.name,
            hsp: target.center,
            r0: target.r0,
            ...(material?.source ? { source: material.source } : {}),
          },
          fit,
          solvents: ranked,
          blends,
          images,
          scaledView: st.scaledView,
        });
        downloadBlob(
          `HSP_report_${target.name.replace(/\W+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`,
          blob,
          'application/pdf',
        );
        toast.success('Report downloaded.');
      } catch (e) {
        toast.error(`Report failed: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setRendering(null);
        setBusy(false);
      }
    },
    [materials, solvents, target],
  );
  const onError = useCallback((e: Error) => {
    toast.error(`Report failed: ${e.message}`);
    setRendering(null);
    setBusy(false);
  }, []);

  return (
    <>
      <Button
        size={size}
        variant="outline"
        onClick={start}
        disabled={busy}
        data-testid="pdf-report"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <FileText className="size-4" aria-hidden />
        )}
        PDF report
      </Button>
      {rendering ? (
        <ReportCharts
          points={rendering.points}
          sphere={{ name: target.name, center: target.center, r0: target.r0, color: '#0e7490' }}
          scaled={s.scaledView}
          topN={20}
          onReady={onReady}
          onError={onError}
        />
      ) : null}
    </>
  );
}
