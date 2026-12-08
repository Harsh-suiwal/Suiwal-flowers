import { Injectable, computed, signal } from '@angular/core';
import { Category, GALLERY_ITEMS, GalleryItem } from './gallery.data';

export type CategoryFilter = Category | 'All';

/** Shared gallery state. Any component can inject this to read or change it. */
@Injectable({ providedIn: 'root' })
export class GalleryStore {
  /** The category chosen in the category bar. */
  readonly category = signal<CategoryFilter>('All');

  /** The photo the user tapped. Step 3 (viewer) will open this. */
  readonly selectedItem = signal<GalleryItem | null>(null);

  /** Photos shown in the grid for the current category. */
  readonly visibleItems = computed(() => {
    const category = this.category();
    return category === 'All' ? GALLERY_ITEMS : GALLERY_ITEMS.filter((item) => item.category === category);
  });

  setCategory(category: CategoryFilter): void {
    this.category.set(category);
  }

  select(item: GalleryItem): void {
    this.selectedItem.set(item);
  }
}
