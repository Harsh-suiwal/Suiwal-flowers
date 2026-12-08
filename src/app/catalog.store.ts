import { Injectable, computed, signal } from '@angular/core';
import { COLLECTIONS, Collection } from './config';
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
}

/** A photo shared into the app that has not been filed into a group yet. */
export interface InboxItem {
  id: string;
  blob: Blob;
  createdAt: number;
}

const LAST_KEY = 'catalog.lastGroup';
const NAMES_KEY = 'catalog.collectionNames';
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
  /** Owner edit mode (unlocked by holding the title). */
  readonly editing = signal(false);
  /** Group screen layout: 2 photos per row or 1. Remembered on this phone. */
  readonly gridCols = signal<1 | 2>(storage?.getItem(COLS_KEY) === '1' ? 1 : 2);
  /** Collection names the owner changed on this phone (id -> name). Defaults come from site.config.json. */
  private readonly nameOverrides = signal<Record<string, string>>(readNames());
  /** Collections in config order, with names as renamed on this phone. */
  readonly namedCollections = computed<Collection[]>(() => {
    const names = this.nameOverrides();
    return COLLECTIONS.map((c) => (names[c.id] ? { ...c, name: names[c.id] } : c));
  });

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

  collectionName(id: string): string {
    return this.namedCollections().find((c) => c.id === id)?.name ?? '';
  }

  /** "Collection › Group" */
  label(groupId: string | null): string {
    const g = groupId ? this.groupById(groupId) : undefined;
    if (!g) return '';
    return `${this.collectionName(g.collectionId)} › ${g.name}`;
  }

  /** Collection name change, kept on this phone. An empty name brings back the default. */
  renameCollection(id: string, name: string): void {
    const next = { ...this.nameOverrides() };
    const clean = name.trim();
    if (clean && clean !== COLLECTIONS.find((c) => c.id === id)?.name) next[id] = clean;
    else delete next[id];
    this.nameOverrides.set(next);
    storage?.setItem(NAMES_KEY, JSON.stringify(next));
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

  /** Shrinks the photo to WebP and saves it into a group. */
  async addPhoto(groupId: string, source: Blob): Promise<Photo> {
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
    const photo: Photo = { id: newId(), groupId, full, thumb, w, h, createdAt: Date.now() };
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
    const photo = await this.addPhoto(groupId, item.blob);
    await remove('inbox', item.id);
    return photo;
  }

  /** Puts photos into the inbox, the same way the phone's Share button does (used for testing on a laptop). */
  async addToInbox(files: Blob[]): Promise<void> {
    const now = Date.now();
    const items = files.map((blob, i) => ({ id: newId(), blob, createdAt: now + i }));
    for (const item of items) await put('inbox', item);
    this.inbox.update((list) => [...list, ...items].sort(byDate));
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

function readNames(): Record<string, string> {
  try {
    const raw = JSON.parse(storage?.getItem(NAMES_KEY) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
