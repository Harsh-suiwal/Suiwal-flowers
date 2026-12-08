import site from './site.config.json';

/** Everything shop-specific comes from site.config.json. */
export const BRAND: string = site.brand;
export const TAGLINE: string = site.tagline;

export interface Palette {
  /** Strong colour for swatches and cards. */
  solid: string;
  /** Very light wash, used to mark the "last used" row. */
  wash: string;
  /** Light tints for group thumbnails when a group has no photo yet. */
  tints: readonly string[];
}

/** Professional palette: green, yellow, red, orange (repeats if there are more collections). */
const PALETTE: readonly Palette[] = [
  { solid: '#1E8E4E', wash: '#E8F6EE', tints: ['#C8EBD5', '#A5DDBB', '#7FCB9D'] },
  { solid: '#E3A600', wash: '#FFF8DE', tints: ['#FFF0BF', '#FFE38A', '#FFD54F'] },
  { solid: '#D32F2F', wash: '#FDECEC', tints: ['#F8D0D0', '#F0A8A8', '#E57F7F'] },
  { solid: '#EF6C00', wash: '#FFF1E3', tints: ['#FFE0C2', '#FFC795', '#FFA95E'] },
];

export interface Collection {
  id: string;
  name: string;
  color: Palette;
}

/** Colour for the collection at this position (repeats after 4). */
export const paletteAt = (i: number): Palette => PALETTE[i % PALETTE.length];

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Starting collections from site.config.json. The owner can rename, add and delete them on the phone. */
export const COLLECTIONS: readonly Collection[] = site.categories.map((name, i) => ({
  id: slug(name),
  name,
  color: PALETTE[i % PALETTE.length],
}));

export const collectionById = (id: string) => COLLECTIONS.find((c) => c.id === id);
