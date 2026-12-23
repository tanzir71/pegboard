// File helpers for the UI iframe: save, zip, copy and read.
import { zipSync } from 'fflate';

export interface FileEntry {
  name: string;
  data: Uint8Array | string;
}

const encoder = new TextEncoder();

export function toBytes(data: Uint8Array | string): Uint8Array {
  return typeof data === 'string' ? encoder.encode(data) : data;
}

/** Save one file through a temporary link. Works inside the plugin iframe. */
export function saveFile(name: string, data: Uint8Array | string | Blob, mime = 'application/octet-stream'): void {
  const blob = data instanceof Blob ? data : new Blob([toBytes(data) as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Zip several files and save the archive. Duplicate names get a numeric suffix. */
export function saveZip(zipName: string, files: FileEntry[]): void {
  const tree: Record<string, Uint8Array> = {};
  for (const f of files) {
    let name = f.name;
    let i = 2;
    while (tree[name]) {
      const dot = f.name.lastIndexOf('.');
      name = dot > 0 ? `${f.name.slice(0, dot)}-${i}${f.name.slice(dot)}` : `${f.name}-${i}`;
      i++;
    }
    tree[name] = toBytes(f.data);
  }
  saveFile(zipName, zipSync(tree, { level: 6 }), 'application/zip');
}

/** Save one file directly, or a zip when there are several. */
export function saveFiles(zipName: string, files: FileEntry[]): void {
  if (files.length === 1) saveFile(files[0].name, files[0].data);
  else if (files.length > 1) saveZip(zipName, files);
}

/** Copy text. The async clipboard API is blocked in plugin iframes, so this uses a hidden textarea. */
export function copyText(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (_e) {
    ok = false;
  }
  area.remove();
  return ok;
}

export function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsText(file);
  });
}

export function readBytes(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsArrayBuffer(file);
  });
}

/** A file name that is safe on Windows, macOS and Linux. */
export function safeName(name: string, fallback = 'untitled'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[ .-]+|[ .-]+$/g, '');
  return cleaned.slice(0, 120) || fallback;
}

/** Decode image bytes to a canvas so they can be resized or re-encoded. */
export async function bytesToCanvas(bytes: Uint8Array, mime = 'image/png'): Promise<HTMLCanvasElement> {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

export function canvasToBytes(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`This browser cannot encode ${mime}`));
          return;
        }
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      mime,
      quality,
    );
  });
}
