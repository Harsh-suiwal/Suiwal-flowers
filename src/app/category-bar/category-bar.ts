import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CATEGORIES } from '../gallery.data';
import { CategoryFilter, GalleryStore } from '../gallery.store';

@Component({
  selector: 'app-category-bar',
  templateUrl: './category-bar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CategoryBar {
  protected readonly store = inject(GalleryStore);
  protected readonly options: readonly CategoryFilter[] = ['All', ...CATEGORIES];
}
