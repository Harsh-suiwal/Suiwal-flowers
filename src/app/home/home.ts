import { ChangeDetectionStrategy, Component, inject, isDevMode } from '@angular/core';
import { CatalogStore } from '../catalog.store';
import { COLLECTIONS } from '../config';
import { NavStore } from '../nav.store';

/** Home: one big tile per collection, cover = its first photo. */
@Component({
  selector: 'app-home',
  templateUrl: './home.html',
  host: { class: 'flex min-h-0 flex-1 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  protected readonly collections = COLLECTIONS;
  /** Only true with ng serve: shows a button that fakes the phone's Share button. */
  protected readonly devMode = isDevMode();

  protected async fakeShare(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    await this.store.addToInbox(files);
    this.nav.go({ name: 'picker' });
  }
}
