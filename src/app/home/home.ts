import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, isDevMode, signal } from '@angular/core';
import { CatalogStore, Photo } from '../catalog.store';
import { NameSheet } from '../name-sheet/name-sheet';
import { exportAll, importFile } from '../transfer';
import { NavStore, closeOnBack } from '../nav.store';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Home: one big card per collection, with its first group covers fanned out like a hand of cards.
 * In edit mode (hold the brand name for 1 second) collections can be renamed, added and deleted.
 */
@Component({
  selector: 'app-home',
  templateUrl: './home.html',
  imports: [NameSheet],
  host: { class: 'flex min-h-0 flex-1 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home implements OnDestroy {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  protected readonly rots = ['-14deg', '0deg', '14deg'];
  /** Only true with ng serve: shows a button that fakes the phone's Share button. */
  protected readonly devMode = isDevMode();

  /** Name sheet: adding a new collection or renaming one. */
  protected readonly sheet = signal<{ id: string | null; name: string } | null>(null);
  /** Collection whose Delete was tapped once; a second tap within 3 seconds deletes it. */
  protected readonly deleteArmed = signal<string | null>(null);
  private disarmTimer: ReturnType<typeof setTimeout> | undefined;
  /** Phone Back closes the name sheet first. */
  private readonly backClosesSheet = closeOnBack(() => {
    if (!this.sheet()) return false;
    this.sheet.set(null);
    return true;
  });

  ngOnDestroy(): void {
    clearTimeout(this.disarmTimer);
  }

  protected saveName(name: string): void {
    const s = this.sheet();
    this.sheet.set(null);
    if (!s) return;
    if (s.id) this.store.renameCollection(s.id, name);
    else this.store.addCollection(name);
  }

  /** Export: every photo in one file, then the phone's Share sheet to send it. */
  protected async exportPhotos(): Promise<void> {
    if (!this.store.photos().length) {
      this.store.say('No photos to export yet');
      return;
    }
    try {
      await exportAll(this.store);
    } catch {
      this.store.say('Export did not work. Please try again');
    }
  }

  /** Import: an export file from another phone. Only adds what is missing. */
  protected async importPhotos(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const { added, skipped } = await importFile(this.store, file);
      this.store.say(
        `Added ${added} photo${added === 1 ? '' : 's'}` + (skipped ? `, ${skipped} already here` : ''),
      );
    } catch {
      this.store.say('That file could not be read');
    }
  }

  /** Delete -> "Sure?" for 3 seconds -> deleted with all its groups and photos. */
  protected async deleteTap(id: string): Promise<void> {
    clearTimeout(this.disarmTimer);
    if (this.deleteArmed() !== id) {
      this.deleteArmed.set(id);
      this.disarmTimer = setTimeout(() => this.deleteArmed.set(null), 3000);
      return;
    }
    this.deleteArmed.set(null);
    await this.store.deleteCollection(id);
  }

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
    const { added } = await this.store.addToInbox(files);
    if (added) this.nav.go({ name: 'picker' });
  }
}
