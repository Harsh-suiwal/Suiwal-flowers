import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { CatalogStore } from '../catalog.store';
import { COLLECTIONS } from '../config';
import { NavStore } from '../nav.store';

/** Full-screen swipe viewer (CSS scroll-snap). Owner can move or delete the photo on screen. */
@Component({
  selector: 'app-viewer',
  templateUrl: './viewer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Viewer {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  protected readonly collections = COLLECTIONS;
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');

  protected readonly groupId = computed(() => {
    const s = this.nav.screen();
    return s.name === 'viewer' ? s.groupId : '';
  });
  protected readonly photos = computed(() => this.store.photosOf(this.groupId()));
  protected readonly index = signal(0);
  protected readonly moving = signal(false);

  constructor() {
    const s = this.nav.screen();
    this.index.set(s.name === 'viewer' ? s.index : 0);
    afterNextRender(() => {
      const el = this.strip().nativeElement;
      el.scrollLeft = this.index() * el.clientWidth;
    });
  }

  protected onScroll(el: HTMLElement): void {
    this.index.set(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
  }

  protected async remove(): Promise<void> {
    const photo = this.photos()[this.index()];
    if (!photo || !confirm('Delete this photo?')) return;
    await this.store.removePhoto(photo.id);
    if (!this.photos().length) this.nav.back();
    else this.index.update((i) => Math.min(i, this.photos().length - 1));
  }

  protected async moveTo(groupId: string): Promise<void> {
    const photo = this.photos()[this.index()];
    this.moving.set(false);
    if (!photo || groupId === this.groupId()) return;
    await this.store.movePhoto(photo.id, groupId);
    if (!this.photos().length) this.nav.back();
    else this.index.update((i) => Math.min(i, this.photos().length - 1));
  }
}
