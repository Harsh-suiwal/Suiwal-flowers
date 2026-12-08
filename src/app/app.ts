import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { CatalogStore, skippedText } from './catalog.store';
import { Collection } from './collection/collection';
import { BRAND, TAGLINE } from './config';
import { Group } from './group/group';
import { Home } from './home/home';
import { listenForBackButton } from './native-back';
import { setImmersive } from './native-bars';
import { ExitDialog } from './exit-dialog/exit-dialog';
import { listenForShares } from './native-share';
import { NavStore, closeOnBack } from './nav.store';
import { Picker } from './picker/picker';
import { Viewer } from './viewer/viewer';

@Component({
  selector: 'app-root',
  imports: [Home, Collection, Group, Viewer, Picker, ExitDialog],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private holdFrom: { x: number; y: number } | null = null;
  private cancelRename = false;

  /** True while the page heading is a text field. */
  protected readonly renaming = signal(false);
  private readonly renameField = viewChild<ElementRef<HTMLInputElement>>('rename');

  /** Phone Back first ends a rename (without saving), then leaves edit mode. */
  private readonly backClosesEditing = closeOnBack(() => {
    if (this.renaming()) {
      this.cancelRename = true;
      this.renaming.set(false);
      return true;
    }
    if (this.store.editing()) {
      this.store.editing.set(false);
      return true;
    }
    return false;
  });

  protected readonly head = computed(() => {
    const s = this.nav.screen();
    if (s.name === 'collection') return { title: this.store.collectionName(s.id), sub: '' };
    if (s.name === 'group') return { title: this.store.groupById(s.id)?.name ?? '', sub: '' };
    return { title: BRAND, sub: this.store.editing() ? 'Editing. Tap Done when finished' : TAGLINE };
  });

  /** Floating back button (bottom left, one thumb). */
  protected readonly showBack = computed(() => {
    const n = this.nav.screen().name;
    return n === 'collection' || n === 'group';
  });

  private readonly loaded: Promise<void>;

  constructor() {
    this.loaded = this.start();
    // Android app: listen right away so a share that opened the app is not missed.
    // Android app: dark status bar icons on the light app background.
    setImmersive(false);
    // Android app: the phone's Back button moves through the app's own screens.
    void listenForBackButton(() => this.nav.handleBack());
    void listenForShares(async (photos) => {
      await this.loaded;
      const { added, skipped } = await this.store.addToInbox(photos);
      if (skipped) this.store.say(skippedText(skipped));
      if (added && this.nav.screen().name !== 'picker') this.nav.go({ name: 'picker' });
    });
    effect(() => {
      const el = this.renameField()?.nativeElement;
      if (el) setTimeout(() => (el.focus(), el.select()));
    });
    // Leaving the screen ends a rename without saving.
    effect(() => {
      this.nav.screen();
      this.renaming.set(false);
    });
  }

  private async start(): Promise<void> {
    await this.store.load();
    const params = new URLSearchParams(location.search);
    if (params.has('shared')) {
      history.replaceState({ depth: 0 }, '', location.pathname);
      if (this.store.inbox().length) this.nav.go({ name: 'picker' });
    }
  }

  /**
   * Holding the heading:
   * - home: 1 second unlocks edit mode
   * - collection or group: half a second turns the name into a text field
   */
  protected holdStart(e: PointerEvent): void {
    if (this.renaming()) return;
    clearTimeout(this.holdTimer);
    this.holdFrom = { x: e.clientX, y: e.clientY };
    const name = this.nav.screen().name;
    if (name === 'home') {
      this.holdTimer = setTimeout(() => {
        this.store.editing.set(true);
        navigator.vibrate?.(30);
      }, 1000);
    } else if (name === 'collection' || name === 'group') {
      this.holdTimer = setTimeout(() => {
        navigator.vibrate?.(20);
        this.renaming.set(true);
      }, 500);
    }
  }

  protected holdMove(e: PointerEvent): void {
    if (this.holdFrom && Math.hypot(e.clientX - this.holdFrom.x, e.clientY - this.holdFrom.y) > 8) this.holdEnd();
  }

  protected holdEnd(): void {
    clearTimeout(this.holdTimer);
    this.holdFrom = null;
  }

  protected renameKey(e: KeyboardEvent, field: HTMLInputElement): void {
    if (e.key === 'Enter') field.blur();
    else if (e.key === 'Escape') {
      this.cancelRename = true;
      field.blur();
    }
  }

  /** Saves on Enter or tap elsewhere. An empty name keeps the old one. */
  protected async saveRename(value: string): Promise<void> {
    if (!this.renaming()) return;
    this.renaming.set(false);
    const cancel = this.cancelRename;
    this.cancelRename = false;
    const name = value.trim();
    if (cancel || !name) return;
    const s = this.nav.screen();
    if (s.name === 'collection') this.store.renameCollection(s.id, name);
    else if (s.name === 'group') await this.store.renameGroup(s.id, name);
  }

  /** Plus button: photos picked from the phone's gallery go to the share picker, like shared photos do. */
  protected async addFromGallery(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []).filter((f) => f.type.startsWith('image/'));
    input.value = '';
    if (!files.length) return;
    const { added, skipped } = await this.store.addToInbox(files);
    if (skipped) this.store.say(skippedText(skipped));
    if (added && this.nav.screen().name !== 'picker') this.nav.go({ name: 'picker' });
  }

  protected toggleCols(): void {
    this.store.setGridCols(this.store.gridCols() === 2 ? 1 : 2);
  }
}
