import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { GALLERY_ITEMS } from './gallery.data';
import { GalleryStore } from './gallery.store';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  it('should render the shop name', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Suiwal Flowers');
  });

  it('should filter photos by category', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelectorAll('app-photo-grid img').length).toBe(GALLERY_ITEMS.length);

    TestBed.inject(GalleryStore).setCategory('Bouquet');
    await fixture.whenStable();
    expect(compiled.querySelectorAll('app-photo-grid img').length).toBe(2);
  });

  it('should store the tapped photo', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('app-photo-grid button')?.click();
    expect(TestBed.inject(GalleryStore).selectedItem()?.id).toBe(GALLERY_ITEMS[0].id);
  });
});
