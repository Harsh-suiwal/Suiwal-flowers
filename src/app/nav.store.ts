import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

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
  /** Things that close before the screen changes (sheets, panels, edit mode). Newest last. */
  private readonly closers: (() => boolean)[] = [];
  /** True while "Close the app?" is showing. */
  readonly exitAsk = signal(false);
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

  /** Goes back n screens (the phone's Back button does the same, one at a time). */
  back(n = 1): void {
    const steps = Math.min(n, this.depth());
    if (steps > 0) history.go(-steps);
  }

  /**
   * The phone's Back button (Android app):
   * 1. closes the "Close the app?" question, if showing
   * 2. else closes the newest open sheet, panel or edit mode
   * 3. else goes back one screen
   * 4. else (on Home) asks before closing the app
   */
  handleBack(): void {
    if (this.exitAsk()) {
      this.exitAsk.set(false);
      return;
    }
    for (let i = this.closers.length - 1; i >= 0; i--) {
      if (this.closers[i]()) return;
    }
    if (this.depth() > 0) this.back();
    else this.exitAsk.set(true);
  }

  /** Adds a closer. It returns true when it closed something. Returns a function that removes it. */
  addCloser(closer: () => boolean): () => void {
    this.closers.push(closer);
    return () => {
      const i = this.closers.lastIndexOf(closer);
      if (i >= 0) this.closers.splice(i, 1);
    };
  }

  /** Replaces the top screens without adding history (e.g. viewer jumps to the next group). */
  swap(screens: Screen[]): void {
    this.stack.update((s) => [...s.slice(0, Math.max(1, s.length - screens.length)), ...screens]);
  }
}

/**
 * Use as a component field: lets the phone's Back button close something on this screen first.
 * Example: private readonly backCloses = closeOnBack(() => this.sheet() && (this.sheet.set(false), true));
 * Removed by itself when the component goes away.
 */
export function closeOnBack(closer: () => boolean): void {
  const remove = inject(NavStore).addCloser(closer);
  inject(DestroyRef).onDestroy(remove);
}
