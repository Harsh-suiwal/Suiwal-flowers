import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { BRAND, COLLECTIONS } from './config';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
  });

  it('shows the brand and one tile per collection', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('header')?.textContent).toContain(BRAND);
    expect(el.querySelectorAll('app-home > div > button').length).toBe(COLLECTIONS.length);
  });
});
