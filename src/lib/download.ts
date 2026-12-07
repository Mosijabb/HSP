/** Triggers a browser download of text or binary content. */
export function downloadBlob(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const downloadText = (name: string, text: string, type = 'text/plain;charset=utf-8') =>
  downloadBlob(name, text, type);

export const downloadCSV = (name: string, csv: string) =>
  downloadBlob(name, `\uFEFF${csv}`, 'text/csv;charset=utf-8');

export const downloadJSON = (name: string, data: unknown) =>
  downloadBlob(name, JSON.stringify(data, null, 2), 'application/json');

/** Reads a user-selected file as text, refusing very large files. */
export async function readFileText(file: File, maxBytes = 20_000_000): Promise<string> {
  if (file.size > maxBytes) throw new Error(`File is larger than ${maxBytes / 1e6} MB.`);
  return file.text();
}
