import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CatalogStore } from '../catalog.store';
import { collectionById } from '../config';
import { NameSheet } from '../name-sheet/name-sheet';
import { NavStore } from '../nav.store';

/** One collection: a list of its groups. Owner can add, rename and delete groups. */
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
  protected readonly color = computed(() => collectionById(this.id())?.color);
  /** null = closed, '' = new group, otherwise the id of the group being renamed. */
  protected readonly sheet = signal<string | null>(null);

  protected async save(name: string): Promise<void> {
    const id = this.sheet();
    this.sheet.set(null);
    if (id) await this.store.renameGroup(id, name);
    else await this.store.addGroup(this.id(), name);
  }

  protected async remove(id: string, name: string): Promise<void> {
    const n = this.store.photosOf(id).length;
    if (confirm(`Delete "${name}" and its ${n} photos?`)) await this.store.deleteGroup(id);
  }
}
