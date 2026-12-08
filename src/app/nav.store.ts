import { Injectable, computed, signal } from '@angular/core';

export type Screen =
  | { name: 'home' }
  | { name: 'collection'; id: string }
  | { name: 'group'; id: string }
  | { name: 'viewer'; groupId: string; index: number }
  | { name: 'picker' };

/** Tiny screen stack that follows the phone's Back button (no router needed). */
@Injectable({ providedIn: 'root' })
export class NavStore {
  private readonly stack = signal<Screen[]>([{ name: 'home' }]);
  readonly screen = computed(() => this.stack().at(-1)!);
  readonly depth = computed(() => this.stack().length - 1);

  constructor() {
    if (typeof window === 'undefined') return;
    history.replaceState({ depth: 0 }, '');
    window.addEventListener('popstate', (e) => {
      const depth = typeof e.state?.depth === 'number' ? e.state.depth : 0;
      this.stack.update((s) => s.slice(0, Math.max(1, depth + 1)));
    });
  }

  go(screen: Screen): void {
    this.stack.update((s) => [...s, screen]);
    history.pushState({ depth: this.depth() }, '');
  }

  back(): void {
    if (this.depth() > 0) history.back();
  }
}
