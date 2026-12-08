import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { CatalogStore, skippedText } from '../catalog.store';
import { NavStore, closeOnBack } from '../nav.store';

const PILL_H = 32;
const PILL_GAP = 24;

/**
 * One group: photos at their own shape in 2 columns (or 1, from the header button).
 * While scrolling, a "seen / total" pill rides down the right edge like a PDF viewer's page number.
 * Owner can shoot or add photos straight into the group.
 * Hold a photo for half a second to select it; then tap more photos and Move or Delete them together.
 */
@Component({
  selector: 'app-group',
  templateUrl: './group.html',
  host: { class: 'relative flex min-h-0 flex-1 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Group implements OnDestroy {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  protected readonly id = computed(() => {
    const s = this.nav.screen();
    return s.name === 'group' ? s.id : '';
  });
  protected readonly photos = computed(() => this.store.photosOf(this.id()));

  // ---- select many ----
  /** Selected photo ids, or null when not selecting. */
  protected readonly selected = signal<ReadonlySet<string> | null>(null);
  protected readonly moving = signal(false);
  protected readonly deleteArmed = signal(false);
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private disarmTimer: ReturnType<typeof setTimeout> | undefined;
  private holdFrom: { x: number; y: number } | null = null;
  private justHeld = false;
  /** Phone Back closes the Move sheet, then ends selecting. */
  private readonly backEndsSelect = closeOnBack(() => {
    if (this.moving()) {
      this.moving.set(false);
      return true;
    }
    if (this.selected()) {
      this.endSelect();
      return true;
    }
    return false;
  });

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

  ngOnDestroy(): void {
    clearTimeout(this.holdTimer);
    clearTimeout(this.disarmTimer);
    clearTimeout(this.pillTimer);
  }

  protected async add(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []).filter((f) => f.type.startsWith('image/'));
    input.value = '';
    if (!files.length) return;
    const skipped = await this.store.addPhotos(this.id(), files);
    if (skipped) this.store.say(skippedText(skipped));
  }

  // ---- select many ----------------------------------------------------------

  protected photoDown(e: PointerEvent, id: string): void {
    this.justHeld = false;
    if (this.selected()) return;
    this.holdFrom = { x: e.clientX, y: e.clientY };
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      this.justHeld = true;
      navigator.vibrate?.(20);
      this.selected.set(new Set([id]));
    }, 500);
  }

  protected photoMove(e: PointerEvent): void {
    if (this.holdFrom && Math.hypot(e.clientX - this.holdFrom.x, e.clientY - this.holdFrom.y) > 10) this.photoUp();
  }

  protected photoUp(): void {
    clearTimeout(this.holdTimer);
    this.holdFrom = null;
  }

  protected photoTap(id: string, index: number): void {
    if (this.justHeld) {
      this.justHeld = false;
      return;
    }
    const sel = this.selected();
    if (!sel) {
      this.nav.go({ name: 'viewer', groupId: this.id(), index });
      return;
    }
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.deleteArmed.set(false);
    if (next.size) this.selected.set(next);
    else this.endSelect();
  }

  protected endSelect(): void {
    this.selected.set(null);
    this.moving.set(false);
    this.deleteArmed.set(false);
  }

  protected async moveTo(groupId: string): Promise<void> {
    const ids = [...(this.selected() ?? [])];
    this.endSelect();
    if (!ids.length) return;
    await this.store.movePhotos(ids, groupId);
    this.store.say(ids.length === 1 ? 'Moved 1 photo' : `Moved ${ids.length} photos`);
  }

  /** Delete -> "Sure?" for 3 seconds -> deleted. */
  protected async deleteTap(): Promise<void> {
    clearTimeout(this.disarmTimer);
    if (!this.deleteArmed()) {
      this.deleteArmed.set(true);
      this.disarmTimer = setTimeout(() => this.deleteArmed.set(false), 3000);
      return;
    }
    const ids = [...(this.selected() ?? [])];
    this.endSelect();
    await this.store.removePhotos(ids);
    this.store.say(ids.length === 1 ? 'Deleted 1 photo' : `Deleted ${ids.length} photos`);
  }
}
