export type Category = 'Varmala' | 'Bouquet' | 'Car Decor' | 'Party Decor';

export const CATEGORIES: readonly Category[] = ['Varmala', 'Bouquet', 'Car Decor', 'Party Decor'];

export interface GalleryItem {
  id: string;
  category: Category;
  title: string;
  /** Small image for the grid, relative to /public. */
  thumb: string;
  /** Large image for the full-screen viewer, relative to /public. */
  full: string;
}

// Temporary placeholders. Replace the .svg files with real .webp photos later.
export const GALLERY_ITEMS: readonly GalleryItem[] = [
  { id: 'varmala-1', category: 'Varmala', title: 'Varmala 1', thumb: 'images/thumbs/varmala-1.svg', full: 'images/full/varmala-1.svg' },
  { id: 'varmala-2', category: 'Varmala', title: 'Varmala 2', thumb: 'images/thumbs/varmala-2.svg', full: 'images/full/varmala-2.svg' },
  { id: 'bouquet-1', category: 'Bouquet', title: 'Bouquet 1', thumb: 'images/thumbs/bouquet-1.svg', full: 'images/full/bouquet-1.svg' },
  { id: 'bouquet-2', category: 'Bouquet', title: 'Bouquet 2', thumb: 'images/thumbs/bouquet-2.svg', full: 'images/full/bouquet-2.svg' },
  { id: 'car-decor-1', category: 'Car Decor', title: 'Car Decor 1', thumb: 'images/thumbs/car-decor-1.svg', full: 'images/full/car-decor-1.svg' },
  { id: 'car-decor-2', category: 'Car Decor', title: 'Car Decor 2', thumb: 'images/thumbs/car-decor-2.svg', full: 'images/full/car-decor-2.svg' },
  { id: 'party-decor-1', category: 'Party Decor', title: 'Party Decor 1', thumb: 'images/thumbs/party-decor-1.svg', full: 'images/full/party-decor-1.svg' },
  { id: 'party-decor-2', category: 'Party Decor', title: 'Party Decor 2', thumb: 'images/thumbs/party-decor-2.svg', full: 'images/full/party-decor-2.svg' },
];
