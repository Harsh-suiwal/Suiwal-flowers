import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { CatalogStore, Photo, Snapshot } from './catalog.store';
import { BRAND } from './config';
import { ZipWriter, readZip, toBase64 } from './zip';

/**
 * Moving photos between phones:
 * - exportAll(): one .zip with every collection, group and photo (plus prices and notes),
 *   saved in Documents and handed to the phone's Share sheet (WhatsApp, Bluetooth, Drive...).
 * - importFile(): reads such a .zip on another phone and adds what is missing. Nothing is overwritten.
 */

const MANIFEST = 'catalog.json';
const fileName = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const brand = BRAND.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Catalog';
  return `${brand} photos ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.zip`;
};

const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

export async function exportAll(store: CatalogStore): Promise<void> {
  const snap = store.snapshot();
  const photos = store.photos();
  const zip = new ZipWriter();
  const name = fileName();
  const native = Capacitor.isNativePlatform();
  const browserParts: BlobPart[] = [];

  // Native: append to the file piece by piece (low memory). Browser: collect, then download.
  let first = true;
  const write = async (parts: Uint8Array[]) => {
    if (!native) {
      browserParts.push(...parts.map((p) => p.slice()));
      return;
    }
    const data = toBase64(parts);
    if (first) await Filesystem.writeFile({ path: name, data, directory: Directory.Documents, recursive: true });
    else await Filesystem.appendFile({ path: name, data, directory: Directory.Documents });
    first = false;
  };

  if (native) await Filesystem.requestPermissions().catch(() => undefined);
  const label = 'Making export file';
  store.progress.set({ label, done: 0, total: photos.length });
  try {
    await write(zip.add(MANIFEST, new TextEncoder().encode(JSON.stringify(snap))));
    for (const [i, p] of photos.entries()) {
      await write(zip.add(`photos/${p.id}.full.webp`, await bytes(p.full)));
      await write(zip.add(`photos/${p.id}.thumb.webp`, await bytes(p.thumb)));
      store.progress.set({ label, done: i + 1, total: photos.length });
    }
    await write(zip.finish());
  } finally {
    store.progress.set(null);
  }

  if (native) {
    const { uri } = await Filesystem.getUri({ path: name, directory: Directory.Documents });
    store.say(`Saved in Documents / ${name}`);
    await Share.share({ title: name, files: [uri] }).catch(() => undefined);
  } else {
    const url = URL.createObjectURL(new Blob(browserParts, { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/** Returns how many photos were added and how many were already on this phone. */
export async function importFile(store: CatalogStore, file: Blob): Promise<{ added: number; skipped: number }> {
  const entries = await readZip(file);
  const manifest = entries.get(MANIFEST);
  if (!manifest) throw new Error('This is not an export file from this app');
  const snap = JSON.parse(await manifest.text()) as Snapshot;
  if (snap?.version !== 1 || !Array.isArray(snap.photos)) throw new Error('Unknown export file');

  store.mergeCollections(snap.collections ?? []);
  for (const g of snap.groups ?? []) await store.importGroup(g);

  let added = 0;
  let skipped = 0;
  const label = 'Importing photos';
  store.progress.set({ label, done: 0, total: snap.photos.length });
  try {
    for (const [i, meta] of snap.photos.entries()) {
      const full = entries.get(`photos/${meta.id}.full.webp`);
      const thumb = entries.get(`photos/${meta.id}.thumb.webp`);
      if (full && thumb) {
        const photo: Photo = {
          ...meta,
          full: new Blob([await full.arrayBuffer()], { type: 'image/webp' }),
          thumb: new Blob([await thumb.arrayBuffer()], { type: 'image/webp' }),
        };
        if (await store.importPhoto(photo)) added++;
        else skipped++;
      }
      store.progress.set({ label, done: i + 1, total: snap.photos.length });
    }
  } finally {
    store.progress.set(null);
  }
  return { added, skipped };
}
