import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CatalogStore } from '../catalog.store';
import { NavStore } from '../nav.store';

const PILL_H = 32;
const PILL_GAP = 24;

/**
 * One group: photos at their own shape in 2 columns (or 1, from the header button).
 * While scrolling, a "seen / total" pill rides down the right edge like a PDF viewer's page number.
 * Owner can shoot or add photos straight into the group.
 */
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
  protected readonly photos = computed(() => this.store.photosOf(this.id()));
  protected readonly busy = signal(0);
  protected readonly placeholders = computed(() => Array.from({ length: this.busy() }));

  protected readonly pill = signal({ on: false, seen: 1, y: 0 });
  private pillTimer: ReturnType<typeof setTimeout> | undefined;

  protected onScroll(el: HTMLElement): void {
    // Only when the photos don't fit on one screen.
    if (el.scrollHeight <= el.clientHeight + 2) return;
    const bottom = el.getBoundingClientRect().bottom;
    let seen = 0;
    el.querySelectorAll('[data-photo]').forEach((b) => {
      if (b.getBoundingClientRect().bottom <= bottom + 1) seen++;
    });
    const frac = Math.min(1, Math.max(0, el.scrollTop / (el.scrollHeight - el.clientHeight)));
    const y = Math.round(frac * (el.clientHeight - PILL_H - PILL_GAP));
    this.pill.set({ on: true, seen: Math.max(1, seen), y });
    clearTimeout(this.pillTimer);
    this.pillTimer = setTimeout(() => this.pill.update((p) => ({ ...p, on: false })), 1000);
  }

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
