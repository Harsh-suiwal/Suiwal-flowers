import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CatalogStore } from '../catalog.store';
import { collectionById } from '../config';
import { NameSheet } from '../name-sheet/name-sheet';
import { NavStore, closeOnBack } from '../nav.store';

/**
 * One collection: its groups as photo stacks with a count badge.
 * Owner can add and delete groups here; renaming is done on the group's own heading.
 */
@Component({
  selector: 'app-collection',
  imports: [NameSheet],
  templateUrl: './collection.html',
  host: { class: 'flex min-h-0 flex-1 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Collection {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  protected readonly id = computed(() => {
    const s = this.nav.screen();
    return s.name === 'collection' ? s.id : '';
  });
  protected readonly sheet = signal(false);
  /** Phone Back closes the "New group" sheet first. */
  private readonly backClosesSheet = closeOnBack(() => {
    if (!this.sheet()) return false;
    this.sheet.set(false);
    return true;
  });

  protected readonly tiles = computed(() => {
    const tints = collectionById(this.id())?.color.tints ?? ['#EFE0C2'];
    return this.store.groupsOf(this.id()).map((g, i) => {
      const photos = this.store.photosOf(g.id);
      return {
        id: g.id,
        name: g.name,
        count: photos.length,
        label: `${g.name}, ${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}`,
        cover: photos[0],
        back1: photos[1],
        back2: photos[2],
        tint: tints[i % tints.length],
      };
    });
  });

  protected async save(name: string): Promise<void> {
    this.sheet.set(false);
    await this.store.addGroup(this.id(), name);
  }

  protected async remove(id: string, name: string): Promise<void> {
    const n = this.store.photosOf(id).length;
    if (confirm(`Delete "${name}" and its ${n} photos?`)) await this.store.deleteGroup(id);
  }
}
