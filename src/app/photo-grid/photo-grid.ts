import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { GalleryItem } from '../gallery.data';
import { GalleryStore } from '../gallery.store';

@Component({
  selector: 'app-photo-grid',
  templateUrl: './photo-grid.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhotoGrid {
  protected readonly store = inject(GalleryStore);

  /** Ids of images that finished loading, used for the fade-in. */
  protected readonly loaded = signal<ReadonlySet<string>>(new Set());

  protected onLoad(id: string): void {
    this.loaded.update((ids) => new Set(ids).add(id));
  }

  protected open(item: GalleryItem): void {
    this.store.select(item);
  }
}
