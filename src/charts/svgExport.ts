/**
 * Export for charts drawn as SVG by the app itself (the 3-D Hansen scene): the SVG is
 * saved as it is, PNG is rasterised in the browser. Interactive overlays are HTML, so they
 * never end up in the file.
 */

/** The exportable SVG inside a chart container, if the chart is one of ours. */
export function findExportSvg(gd: HTMLElement): SVGSVGElement | null {
  return gd.querySelector<SVGSVGElement>('svg[data-export]');
}

function serialize(svg: SVGSVGElement): { text: string; width: number; height: number } {
  const width = Math.round(svg.clientWidth || Number(svg.getAttribute('width')) || 900);
  const height = Math.round(svg.clientHeight || Number(svg.getAttribute('height')) || 600);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  for (const a of ['tabindex', 'class', 'role', 'aria-label', 'data-export'])
    clone.removeAttribute(a);
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
  return { text, width, height };
}

async function rasterize(
  text: string,
  width: number,
  height: number,
  scale: number,
): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The chart could not be rasterised.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2-D canvas available.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves the chart as SVG, or as PNG at twice its on-screen size. */
export async function exportSvgChart(
  svg: SVGSVGElement,
  format: 'png' | 'svg',
  filename: string,
): Promise<void> {
  const { text, width, height } = serialize(svg);
  if (format === 'svg') {
    download(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }), `${filename}.svg`);
    return;
  }
  const canvas = await rasterize(text, width, height, 2);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('PNG encoding failed.');
  download(blob, `${filename}.png`);
}

/** PNG data URL of the chart at width × height (2× pixel density), for the PDF report. */
export async function svgChartToDataURL(
  svg: SVGSVGElement,
  width: number,
  height: number,
): Promise<string> {
  const { text } = serialize(svg);
  const canvas = await rasterize(text, width, height, 2);
  return canvas.toDataURL('image/png');
}
