import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CatalogStore } from './catalog.store';
import { Collection } from './collection/collection';
import { BRAND, TAGLINE, collectionById } from './config';
import { Group } from './group/group';
import { Home } from './home/home';
import { NavStore } from './nav.store';
import { Picker } from './picker/picker';
import { Viewer } from './viewer/viewer';

@Component({
  selector: 'app-root',
  imports: [Home, Collection, Group, Viewer, Picker],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  private holdTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly head = computed(() => {
    const s = this.nav.screen();
    const editing = this.store.editing();
    if (s.name === 'collection') {
      const n = this.store.groupsOf(s.id).length;
      return { title: collectionById(s.id)?.name ?? '', sub: `${n} ${n === 1 ? 'group' : 'groups'}` };
    }
    if (s.name === 'group') {
      const g = this.store.groupById(s.id);
      const n = this.store.photosOf(s.id).length;
      return { title: g?.name ?? '', sub: `${collectionById(g?.collectionId ?? '')?.name ?? ''} · ${n} photos` };
    }
    return { title: BRAND, sub: editing ? 'Editing. Tap Done when finished' : TAGLINE };
  });

  constructor() {
    void this.start();
  }

  private async start(): Promise<void> {
    await this.store.load();
    const params = new URLSearchParams(location.search);
    if (params.has('shared')) {
      history.replaceState({ depth: 0 }, '', location.pathname);
      if (this.store.inbox().length) this.nav.go({ name: 'picker' });
    }
  }

  /** Hold the title for 1 second to unlock edit mode. */
  protected holdStart(): void {
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      this.store.editing.set(true);
      navigator.vibrate?.(30);
    }, 1000);
  }

  protected holdEnd(): void {
    clearTimeout(this.holdTimer);
  }
}
