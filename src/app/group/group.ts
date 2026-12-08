import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CatalogStore } from '../catalog.store';
import { NavStore } from '../nav.store';

/** One group: a grid of its photos. Owner can shoot or add photos straight into it. */
@Component({
  selector: 'app-group',
  templateUrl: './group.html',
  host: { class: 'relative flex min-h-0 flex-1 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Group {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  protected readonly id = computed(() => {
    const s = this.nav.screen();
    return s.name === 'group' ? s.id : '';
  });
  protected readonly busy = signal(0);
  protected readonly placeholders = computed(() => Array.from({ length: this.busy() }));

  protected async add(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.busy.update((n) => n + files.length);
    for (const file of files) {
      try {
        await this.store.addPhoto(this.id(), file);
      } finally {
        this.busy.update((n) => n - 1);
      }
    }
  }
}
