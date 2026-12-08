import { Injectable, computed, signal } from '@angular/core';
import { COLLECTIONS, Collection, paletteAt } from './config';
import { getAll, put, remove } from './db';
import { imageSize, toWebp } from './image';

export interface Group {
  id: string;
  collectionId: string;
  name: string;
  createdAt: number;
}

export interface Photo {
  id: string;
  groupId: string;
  full: Blob;
  thumb: Blob;
  w: number;
  h: number;
  createdAt: number;
  /** Today's price as digits only. Changes with the season, so it is only shown in the viewer's bottom panel. */
  price?: string;
  /** Owner's own note about this photo. */
  note?: string;
  /** Fingerprint of the original photo, used to spot duplicates. */
  src?: string;
}

/** A photo shared into the app that has not been filed into a group yet. */
export interface InboxItem {
  id: string;
  blob: Blob;
  createdAt: number;
  /** Fingerprint of the photo, used to spot duplicates. */
  src?: string;
}

/** Everything needed to rebuild the catalog on another phone, without the photo files. */
export interface Snapshot {
  version: 1;
  collections: { id: string; name: string }[];
  groups: Group[];
  photos: Omit<Photo, 'full' | 'thumb'>[];
}

/** A long job's progress, shown as a full-screen "12 of 40" card. */
export interface Progress {
  label: string;
  done: number;
  total: number;
}

const LAST_KEY = 'catalog.lastGroup';
const NAMES_KEY = 'catalog.collectionNames';
const COLLECTIONS_KEY = 'catalog.collections';
const COLS_KEY = 'catalog.gridCols';
const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
const byDate = <T extends { createdAt: number }>(a: T, b: T) => a.createdAt - b.createdAt;
const storage = typeof localStorage !== 'undefined' ? localStorage : null;

/** All groups and photos on this phone. Nothing leaves the device. */
@Injectable({ providedIn: 'root' })
export class CatalogStore {
  readonly groups = signal<Group[]>([]);
  readonly photos = signal<Photo[]>([]);
  readonly inbox = signal<InboxItem[]>([]);
  readonly ready = signal(false);
  readonly lastGroupId = signal<string | null>(storage?.getItem(LAST_KEY) ?? null);
  /** Long job in progress (adding many photos, saving a backup). */
  readonly progress = signal<Progress | null>(null);
  /** Short message shown at the bottom for a few seconds. */
  readonly notice = signal('');
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Owner edit mode (unlocked by holding the title). */
  readonly editing = signal(false);
  /** Group screen layout: 2 photos per row or 1. Remembered on this phone. */
  readonly gridCols = signal<1 | 2>(storage?.getItem(COLS_KEY) === '1' ? 1 : 2);
  /** The collections on this phone, in order. Starts from site.config.json; the owner can change them. */
  private readonly collectionList = signal<CollectionEntry[]>(readCollections());
  /** Collections in order, each with its colour. */
  readonly namedCollections = computed<Collection[]>(() =>
    this.collectionList().map((c, i) => ({ id: c.id, name: c.name, color: paletteAt(i) })),
  );

  private urls = new Map<string, string>();

  async load(): Promise<void> {
    const [groups, photos, inbox] = await Promise.all([
      getAll<Group>('groups'),
      getAll<Photo>('photos'),
      getAll<InboxItem>('inbox'),
    ]);
    this.groups.set(groups.sort(byDate));
    this.photos.set(photos.sort(byDate));
    this.inbox.set(inbox.sort(byDate));
    if (!this.groupById(this.lastGroupId() ?? '')) this.setLast(null);
    this.ready.set(true);
  }

  async reloadInbox(): Promise<void> {
    this.inbox.set((await getAll<InboxItem>('inbox')).sort(byDate));
  }

  // ---- reading -------------------------------------------------------

  groupById(id: string): Group | undefined {
    return this.groups().find((g) => g.id === id);
  }

  groupsOf(collectionId: string): Group[] {
    return this.groups().filter((g) => g.collectionId === collectionId);
  }

  photosOf(groupId: string): Photo[] {
    return this.photos().filter((p) => p.groupId === groupId);
  }

  coverOfGroup(groupId: string): Photo | undefined {
    return this.photos().find((p) => p.groupId === groupId);
  }

  /** A collection's cover is the first photo of its first group that has one. */
  coverOfCollection(collectionId: string): Photo | undefined {
    for (const g of this.groupsOf(collectionId)) {
      const cover = this.coverOfGroup(g.id);
      if (cover) return cover;
    }
    return undefined;
  }

  countOfCollection(collectionId: string): number {
    const ids = new Set(this.groupsOf(collectionId).map((g) => g.id));
    return this.photos().filter((p) => ids.has(p.groupId)).length;
  }

  collectionById(id: string): Collection | undefined {
    return this.namedCollections().find((c) => c.id === id);
  }

  collectionName(id: string): string {
    return this.namedCollections().find((c) => c.id === id)?.name ?? '';
  }

  /** "Collection › Group" */
  label(groupId: string | null): string {
    const g = groupId ? this.groupById(groupId) : undefined;
    if (!g) return '';
    return `${this.collectionName(g.collectionId)} › ${g.name}`;
  }

  // ---- collections (kept on this phone) ----------------------------------

  /** Renames a collection. An empty name keeps the old one. */
  renameCollection(id: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.saveCollections(this.collectionList().map((c) => (c.id === id ? { ...c, name: clean } : c)));
  }

  /** Adds a collection at the end. */
  addCollection(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.saveCollections([...this.collectionList(), { id: newId(), name: clean }]);
  }

  /** Deletes a collection with all its groups and photos. */
  async deleteCollection(id: string): Promise<void> {
    for (const g of this.groupsOf(id)) await this.deleteGroup(g.id);
    this.saveCollections(this.collectionList().filter((c) => c.id !== id));
  }

  // ---- moving between phones (see transfer.ts) ----------------------------

  snapshot(): Snapshot {
    return {
      version: 1,
      collections: this.collectionList(),
      groups: this.groups(),
      photos: this.photos().map(({ full: _f, thumb: _t, ...rest }) => rest),
    };
  }

  /** Adds collections this phone does not have yet (matched by id), keeping this phone's names. */
  mergeCollections(list: { id: string; name: string }[]): void {
    const have = new Set(this.collectionList().map((c) => c.id));
    const extra = list.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && !have.has(c.id));
    if (extra.length) this.saveCollections([...this.collectionList(), ...extra.map((c) => ({ id: c.id, name: c.name }))]);
  }

  /** Adds a group if this phone does not have it yet. */
  async importGroup(group: Group): Promise<void> {
    if (!group?.id || this.groupById(group.id)) return;
    await put('groups', group);
    this.groups.update((list) => [...list, group]);
  }

  /** Adds a photo unless this phone already has it. Returns false when skipped. */
  async importPhoto(photo: Photo): Promise<boolean> {
    if (this.photos().some((p) => p.id === photo.id) || (photo.src && this.isKnown(photo.src))) return false;
    if (!this.groupById(photo.groupId)) return false;
    await put('photos', photo);
    this.photos.update((list) => [...list, photo]);
    return true;
  }

  private saveCollections(list: CollectionEntry[]): void {
    this.collectionList.set(list);
    storage?.setItem(COLLECTIONS_KEY, JSON.stringify(list));
  }

  setGridCols(cols: 1 | 2): void {
    this.gridCols.set(cols);
    storage?.setItem(COLS_KEY, String(cols));
  }

  url(photo: Photo, kind: 'thumb' | 'full'): string {
    const key = photo.id + kind;
    let url = this.urls.get(key);
    if (!url) {
      url = URL.createObjectURL(kind === 'thumb' ? photo.thumb : photo.full);
      this.urls.set(key, url);
    }
    return url;
  }

  // ---- groups --------------------------------------------------------

  async addGroup(collectionId: string, name: string): Promise<Group> {
    const group: Group = { id: newId(), collectionId, name: name.trim(), createdAt: Date.now() };
    await put('groups', group);
    this.groups.update((list) => [...list, group]);
    return group;
  }

  async renameGroup(id: string, name: string): Promise<void> {
    const group = this.groupById(id);
    if (!group) return;
    const next = { ...group, name: name.trim() };
    await put('groups', next);
    this.groups.update((list) => list.map((g) => (g.id === id ? next : g)));
  }

  async deleteGroup(id: string): Promise<void> {
    for (const p of this.photosOf(id)) await this.removePhoto(p.id);
    await remove('groups', id);
    this.groups.update((list) => list.filter((g) => g.id !== id));
    if (this.lastGroupId() === id) this.setLast(null);
  }

  // ---- photos --------------------------------------------------------

  /** Shows a short message at the bottom of the screen. */
  say(message: string): void {
    clearTimeout(this.noticeTimer);
    this.notice.set(message);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 3500);
  }

  /** True when this exact photo is already filed or waiting in the stack. */
  isKnown(src: string): boolean {
    return this.photos().some((p) => p.src === src) || this.inbox().some((i) => i.src === src);
  }

  /**
   * Adds photos from the gallery straight into a group, skipping ones already in the app.
   * Returns how many were skipped as duplicates.
   */
  async addPhotos(groupId: string, files: Blob[]): Promise<number> {
    let skipped = 0;
    this.progress.set({ label: 'Adding photos', done: 0, total: files.length });
    try {
      for (const [i, file] of files.entries()) {
        const src = await fingerprint(file);
        if (this.isKnown(src)) skipped++;
        else await this.addPhoto(groupId, file, src);
        this.progress.set({ label: 'Adding photos', done: i + 1, total: files.length });
      }
    } finally {
      this.progress.set(null);
    }
    return skipped;
  }

  /** Shrinks the photo to WebP and saves it into a group. */
  async addPhoto(groupId: string, source: Blob, src?: string): Promise<Photo> {
    let full: Blob, thumb: Blob, w: number, h: number;
    try {
      const big = await toWebp(source, 1600);
      const small = await toWebp(source, 480);
      ({ blob: full, w, h } = big);
      thumb = small.blob;
    } catch {
      full = thumb = source;
      ({ w, h } = await imageSize(source));
    }
    const photo: Photo = { id: newId(), groupId, full, thumb, w, h, createdAt: Date.now(), src: src ?? (await fingerprint(source)) };
    await put('photos', photo);
    this.photos.update((list) => [...list, photo]);
    this.setLast(groupId);
    return photo;
  }

  async removePhoto(id: string): Promise<void> {
    await remove('photos', id);
    this.photos.update((list) => list.filter((p) => p.id !== id));
    for (const kind of ['thumb', 'full']) {
      const url = this.urls.get(id + kind);
      if (url) URL.revokeObjectURL(url);
      this.urls.delete(id + kind);
    }
  }

  /** Saves price and/or note on a photo. */
  async updatePhoto(id: string, patch: Pick<Photo, 'price' | 'note'>): Promise<void> {
    const photo = this.photos().find((p) => p.id === id);
    if (!photo) return;
    const next = { ...photo, ...patch };
    await put('photos', next);
    this.photos.update((list) => list.map((p) => (p.id === id ? next : p)));
  }

  /** Moves several photos into one group. */
  async movePhotos(ids: readonly string[], groupId: string): Promise<void> {
    for (const id of ids) await this.movePhoto(id, groupId);
  }

  /** Deletes several photos. */
  async removePhotos(ids: readonly string[]): Promise<void> {
    for (const id of ids) await this.removePhoto(id);
  }

  async movePhoto(id: string, groupId: string): Promise<void> {
    const photo = this.photos().find((p) => p.id === id);
    if (!photo) return;
    const next = { ...photo, groupId };
    await put('photos', next);
    this.photos.update((list) => list.map((p) => (p.id === id ? next : p)));
  }

  // ---- inbox (shared photos waiting to be filed) ----------------------

  /** Takes a shared photo out of the inbox and files it. Returns the saved photo for Undo. */
  async file(item: InboxItem, groupId: string): Promise<Photo> {
    this.inbox.update((list) => list.filter((i) => i.id !== item.id));
    this.setLast(groupId);
    const photo = await this.addPhoto(groupId, item.blob, item.src);
    await remove('inbox', item.id);
    return photo;
  }

  /** Skip: the photo leaves the stack without being saved (the original stays in the phone's gallery). */
  async discard(item: InboxItem): Promise<void> {
    this.inbox.update((list) => list.filter((i) => i.id !== item.id));
    await remove('inbox', item.id);
  }

  /** Undo of discard(). */
  async undiscard(item: InboxItem): Promise<void> {
    await put('inbox', item);
    this.inbox.update((list) => [...list, item].sort(byDate));
  }

  /**
   * Puts photos on the stack (plus button, phone's Share button), skipping ones already in the app.
   * Returns how many were added and how many were skipped as duplicates.
   */
  async addToInbox(files: Blob[]): Promise<{ added: number; skipped: number }> {
    const now = Date.now();
    let added = 0;
    let skipped = 0;
    const many = files.length > 3;
    if (many) this.progress.set({ label: 'Adding photos', done: 0, total: files.length });
    try {
      for (const [i, blob] of files.entries()) {
        const src = await fingerprint(blob);
        if (this.isKnown(src)) {
          skipped++;
        } else {
          const item: InboxItem = { id: newId(), blob, createdAt: now + i, src };
          await put('inbox', item);
          this.inbox.update((list) => [...list, item].sort(byDate));
          added++;
        }
        if (many) this.progress.set({ label: 'Adding photos', done: i + 1, total: files.length });
      }
    } finally {
      if (many) this.progress.set(null);
    }
    return { added, skipped };
  }

  /** Undo of file(): the photo goes back to the front of the inbox. */
  async unfile(item: InboxItem, photo: Promise<Photo>): Promise<void> {
    await this.removePhoto((await photo).id);
    await put('inbox', item);
    this.inbox.update((list) => [...list, item].sort(byDate));
  }

  private setLast(groupId: string | null): void {
    this.lastGroupId.set(groupId);
    if (groupId) storage?.setItem(LAST_KEY, groupId);
    else storage?.removeItem(LAST_KEY);
  }

}

/** "3 photos were already in the app" */
export function skippedText(n: number): string {
  return n === 1 ? '1 photo was already in the app' : `${n} photos were already in the app`;
}

/** A short fingerprint of a photo's bytes (SHA-256), so the same photo is not added twice. */
async function fingerprint(blob: Blob): Promise<string> {
  try {
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    // No secure crypto (very old phone): no duplicate check rather than a wrong one.
    return newId();
  }
}

interface CollectionEntry {
  id: string;
  name: string;
}

/**
 * The phone's own collection list. The first time, it starts from site.config.json
 * (keeping any names renamed with the older version of the app).
 */
function readCollections(): CollectionEntry[] {
  try {
    const raw = JSON.parse(storage?.getItem(COLLECTIONS_KEY) ?? 'null');
    if (Array.isArray(raw)) {
      return raw.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string');
    }
  } catch {
    // Unreadable: start again from the config.
  }
  const names = readNames();
  return COLLECTIONS.map((c) => ({ id: c.id, name: names[c.id] || c.name }));
}

function readNames(): Record<string, string> {
  try {
    const raw = JSON.parse(storage?.getItem(NAMES_KEY) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
