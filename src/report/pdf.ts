/**
 * One-click PDF report (spec §7): material, fit quality, top solvents, top blends and
 * figures, with the date and app version. Uses jsPDF with an embedded Unicode font
 * (DejaVu Sans, Bitstream Vera licence) so that δ, ½, Σ and ≥ render correctly.
 */
import type { jsPDF as JsPDF } from 'jspdf';
import { flagLabel } from '@/lib/flags';
import type { BlendResult, FitResult, HSP } from '@/core';
import { APP_NAME, APP_VERSION, BUILD_DATE } from '@/lib/version';

export interface ReportImage {
  title: string;
  dataUrl: string;
  /** Width / height ratio. */
  aspect: number;
}

export interface ReportData {
  material: { name: string; hsp: HSP; r0: number; source?: string };
  fit?: { result: FitResult; testSetName: string } | undefined;
  solvents: {
    name: string;
    cas?: string;
    hsp: HSP;
    ra: number;
    red: number;
    bp?: number;
    flags: string[];
  }[];
  blends?: { results: BlendResult[]; temperature: number } | undefined;
  images: ReportImage[];
  scaledView: boolean;
}

const M = 15; // margin (mm)
const W = 210;
const H = 297;

async function loadFont(doc: JsPDF, url: string, vfsName: string, family: string, style: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load font ${url}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000)
    bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  doc.addFileToVFS(vfsName, btoa(bin));
  doc.addFont(vfsName, family, style);
}

class Writer {
  y = M;
  readonly doc: JsPDF;
  constructor(doc: JsPDF) {
    this.doc = doc;
  }
  ensure(h: number) {
    if (this.y + h > H - M - 6) {
      this.doc.addPage();
      this.y = M;
    }
  }
  heading(text: string, size = 13) {
    this.ensure(12);
    this.y += 3;
    this.doc.setFont('DejaVu', 'bold').setFontSize(size).setTextColor(25);
    this.doc.text(text, M, this.y);
    this.y += size * 0.45 + 1.5;
    this.doc.setFont('DejaVu', 'normal');
  }
  para(text: string, size = 9, color = 60) {
    this.doc.setFontSize(size).setTextColor(color);
    const lines = this.doc.splitTextToSize(text, W - 2 * M) as string[];
    for (const l of lines) {
      this.ensure(size * 0.45);
      this.doc.text(l, M, this.y);
      this.y += size * 0.42;
    }
    this.y += 1.5;
  }
  table(header: string[], rows: string[][], widths: number[], align: ('l' | 'r')[]) {
    const size = 7.5;
    const lh = 4.2;
    const drawHeader = () => {
      this.doc.setFont('DejaVu', 'bold').setFontSize(size).setTextColor(40);
      let x = M;
      header.forEach((h, i) => {
        const w = widths[i]!;
        this.doc.text(h, align[i] === 'r' ? x + w - 1 : x + 1, this.y, {
          align: align[i] === 'r' ? 'right' : 'left',
        });
        x += w;
      });
      this.y += 1.2;
      this.doc
        .setDrawColor(150)
        .setLineWidth(0.2)
        .line(M, this.y, M + widths.reduce((a, b) => a + b, 0), this.y);
      this.y += lh - 1;
      this.doc.setFont('DejaVu', 'normal');
    };
    this.ensure(lh * 3);
    drawHeader();
    for (const r of rows) {
      const cells = r.map((c, i) => this.doc.splitTextToSize(c, widths[i]! - 2) as string[]);
      const hRow = Math.max(...cells.map((c) => c.length)) * (lh - 0.6) + 0.6;
      if (this.y + hRow > H - M - 6) {
        this.doc.addPage();
        this.y = M;
        drawHeader();
      }
      this.doc.setFontSize(size).setTextColor(30);
      let x = M;
      cells.forEach((c, i) => {
        const w = widths[i]!;
        c.forEach((line, j) => {
          this.doc.text(line, align[i] === 'r' ? x + w - 1 : x + 1, this.y + j * (lh - 0.6), {
            align: align[i] === 'r' ? 'right' : 'left',
          });
        });
        x += w;
      });
      this.y += hRow;
    }
    this.y += 2;
  }
  image(img: ReportImage, maxH = 120) {
    let w = W - 2 * M;
    let h = w / img.aspect;
    if (h > maxH) {
      h = maxH;
      w = h * img.aspect;
    }
    this.ensure(h + 8);
    this.doc.setFont('DejaVu', 'bold').setFontSize(9).setTextColor(40);
    this.doc.text(img.title, M, this.y);
    this.y += 2;
    this.doc.addImage(img.dataUrl, 'PNG', M + (W - 2 * M - w) / 2, this.y, w, h, undefined, 'FAST');
    this.y += h + 4;
    this.doc.setFont('DejaVu', 'normal');
  }
}

const f2 = (v: number) => v.toFixed(2);

export async function buildReportPDF(data: ReportData): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  await loadFont(
    doc,
    `${import.meta.env.BASE_URL}fonts/DejaVuSans.ttf`,
    'DejaVuSans.ttf',
    'DejaVu',
    'normal',
  );
  await loadFont(
    doc,
    `${import.meta.env.BASE_URL}fonts/DejaVuSans-Bold.ttf`,
    'DejaVuSans-Bold.ttf',
    'DejaVu',
    'bold',
  );
  doc.setFont('DejaVu', 'normal');
  doc.setProperties({
    title: `HSP report — ${data.material.name}`,
    creator: `${APP_NAME} ${APP_VERSION}`,
  });
  const w = new Writer(doc);
  const now = new Date();

  doc.setFont('DejaVu', 'bold').setFontSize(17).setTextColor(20);
  doc.text('Hansen solubility parameter report', M, w.y + 4);
  w.y += 11;
  w.para(
    `${APP_NAME} v${APP_VERSION} (build ${BUILD_DATE}) · generated ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC · units MPa½`,
    8.5,
    90,
  );

  const m = data.material;
  w.heading('1. Material');
  w.table(
    ['Material', 'δD', 'δP', 'δH', 'R0', 'Source'],
    [[m.name, f2(m.hsp[0]), f2(m.hsp[1]), f2(m.hsp[2]), f2(m.r0), m.source ?? '—']],
    [42, 16, 16, 16, 16, 74],
    ['l', 'r', 'r', 'r', 'r', 'l'],
  );

  w.heading('2. Fit quality');
  if (data.fit) {
    const r = data.fit.result;
    w.para(
      `Test set "${data.fit.testSetName}": ${r.points.length} solvents (${r.nGood} good, ${r.nBad} bad). Objective: ${
        r.objective === 'desirability'
          ? 'Hansen/HSPiP desirability (DATA FIT)'
          : 'legacy v2.1 (misclassified + 0.01·R0)'
      }. Fitted centre (${f2(r.center[0])}, ${f2(r.center[1])}, ${f2(r.center[2])}), R0 ${f2(r.r0)}. DATA FIT ${r.dataFit.toFixed(4)}; ${
        r.misclassified.length
      } of ${r.points.length} misclassified (accuracy ${(r.accuracy * 100).toFixed(1)} %).`,
    );
    if (r.misclassified.length) {
      w.table(
        ['Misclassified solvent', 'Score', 'Ra', 'RED', 'Aᵢ'],
        r.misclassified.map((p) => [
          p.name,
          String(p.score),
          f2(p.ra),
          p.red.toFixed(3),
          p.desirability.toFixed(4),
        ]),
        [80, 20, 25, 25, 30],
        ['l', 'r', 'r', 'r', 'r'],
      );
    }
  } else {
    w.para('No sphere fit was run for this material in the current session.');
  }

  w.heading('3. Best single solvents');
  w.table(
    ['#', 'Solvent', 'CAS', 'δD', 'δP', 'δH', 'Ra', 'RED', 'bp °C', 'Flags'],
    data.solvents.map((s, i) => [
      String(i + 1),
      s.name,
      s.cas ?? '',
      s.hsp[0].toFixed(1),
      s.hsp[1].toFixed(1),
      s.hsp[2].toFixed(1),
      f2(s.ra),
      s.red.toFixed(3),
      s.bp !== undefined ? s.bp.toFixed(0) : '—',
      s.flags.map(flagLabel).join(', '),
    ]),
    [8, 40, 20, 11, 11, 11, 12, 13, 13, 41],
    ['r', 'l', 'l', 'r', 'r', 'r', 'r', 'r', 'r', 'l'],
  );

  w.heading('4. Best blends');
  if (data.blends && data.blends.results.length) {
    if (data.blends.temperature !== 25)
      w.para(`Experimental: candidate HSPs corrected to ${data.blends.temperature} °C.`);
    w.table(
      ['#', 'Composition (vol %)', 'Ra', 'RED', 'ΔP', 'Compliance flags'],
      data.blends.results.map((b, i) => [
        String(i + 1),
        b.components.map((c) => `${c.name} ${(c.fraction * 100).toFixed(1)}%`).join(' + '),
        b.ra.toFixed(3),
        b.red !== undefined ? b.red.toFixed(3) : '—',
        b.deltaP.toFixed(1),
        b.compliance.map((c) => `${flagLabel(c.flag)} (${c.name})`).join(', ') || 'none listed',
      ]),
      [8, 78, 14, 14, 12, 54],
      ['r', 'l', 'r', 'r', 'r', 'l'],
    );
  } else {
    w.para('No blend optimization was run for this material in the current session.');
  }

  if (data.images.length) {
    doc.addPage();
    w.y = M;
    w.heading('5. Figures');
    w.para(
      data.scaledView
        ? 'Axes use the Ra-scaled δD coordinate (2δD), so the solubility region is a sphere of radius R0.'
        : 'Plain δD axes: the solubility region is an ellipsoid with semi-axis R0/2 along δD.',
    );
    data.images.forEach((img, i) => w.image(img, i === 1 ? 70 : 115));
  }

  w.heading('6. Method and caveats');
  w.para(
    'Ra² = 4(δD₁ − δD₂)² + (δP₁ − δP₂)² + (δH₁ − δH₂)²; RED = Ra/R0 (Hansen 2007). Blends: linear volume-fraction mixing, optimum per solvent set found exactly (convex QP). ' +
      'Miscibility of blend components is not checked; ΔP is a heuristic. Hazard flags are indicative only (check the ECHA C&L Inventory and supplier SDS). ' +
      'Default solvent values must be verified against the primary source before publication use.',
    8.5,
  );
  w.para(
    'Methods: Jabbari M. et al. (2018) J. Inform. Tech. Softw. Eng. 8:242, doi:10.4172/2165-7866.1000242; Jabbari M. et al. (2019) Z. Phys. Chem., doi:10.1515/zpch-2018-1299. ' +
      'Hansen C.M. (2007) Hansen Solubility Parameters: A User’s Handbook, 2nd ed., CRC Press.',
    8.5,
  );

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5).setTextColor(120);
    doc.text(
      `${APP_NAME} v${APP_VERSION} · ${data.material.name} · page ${p} of ${pages}`,
      M,
      H - 8,
    );
  }
  return doc.output('blob');
}
