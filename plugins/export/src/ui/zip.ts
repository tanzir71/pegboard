// Saving several files. Pictures and PDFs are stored in the zip as they are: they are compressed already, and
// deflating them again would freeze the window for seconds and save almost nothing. Text is deflated.
import { saveFile, toBytes, type FileEntry } from '@ofp/kit';
import { zipSync, type Zippable } from 'fflate';

const ALREADY_COMPRESSED = /\.(png|jpe?g|webp|gif|pdf|ico|pptx|zip)$/i;

const TYPES: Record<string, string | undefined> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  gif: 'image/gif',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function zipBytes(files: ReadonlyArray<FileEntry>): Uint8Array {
  const tree: Zippable = {};
  for (const file of files) tree[file.name] = [toBytes(file.data), { level: ALREADY_COMPRESSED.test(file.name) ? 0 : 6 }];
  return zipSync(tree);
}

/** One file is saved under its own name (without folders); several become a zip that keeps the folders. */
export function saveAll(zipName: string, files: ReadonlyArray<FileEntry>): void {
  if (files.length === 0) return;
  if (files.length === 1) {
    const name = files[0].name.split('/').pop() || files[0].name;
    const kind = (name.split('.').pop() || '').toLowerCase();
    saveFile(name, files[0].data, TYPES[kind]);
    return;
  }
  saveFile(zipName, zipBytes(files), 'application/zip');
}
