import { ChangeDetectionStrategy, Component, computed, inject, isDevMode } from '@angular/core';
import { CatalogStore, Photo } from '../catalog.store';
import { NavStore } from '../nav.store';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Home: one big card per collection, with its first group covers fanned out like a hand of cards. */
@Component({
  selector: 'app-home',
  templateUrl: './home.html',
  host: { class: 'flex min-h-0 flex-1 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  protected readonly rots = ['-14deg', '0deg', '14deg'];
  /** Only true with ng serve: shows a button that fakes the phone's Share button. */
  protected readonly devMode = isDevMode();

  protected readonly cards = computed(() =>
    this.store.namedCollections().map((c) => {
      const groups = this.store.groupsOf(c.id);
      const covers = groups.map((g) => this.store.coverOfGroup(g.id)).filter((p): p is Photo => !!p).slice(0, 3);
      // Empty slots show as faint dashed cards, so an empty collection still looks like a deck.
      const fan: (Photo | null)[] = covers.length ? covers : [null, null, null];
      return {
        id: c.id,
        name: c.name,
        color: c.color.solid,
        meta: `${plural(groups.length, 'group')} · ${plural(this.store.countOfCollection(c.id), 'photo')}`,
        fan,
      };
    }),
  );

  protected async fakeShare(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    await this.store.addToInbox(files);
    this.nav.go({ name: 'picker' });
  }
}
