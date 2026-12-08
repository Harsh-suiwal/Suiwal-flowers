import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { CatalogStore, InboxItem, Photo } from '../catalog.store';
import { NameSheet } from '../name-sheet/name-sheet';
import { NavStore, closeOnBack } from '../nav.store';

/* Geometry (px). Rows are fixed height so the tunnel lines up with the list. */
const ROW = 44; // height of every row
const TREE_TOP = 32; // empty space above the first collection inside the card
const R = 10; // corner radius of tunnel bends
const TRUNK_X = 26; // main tunnel
const GTRUNK_X = 50; // tunnel inside a collection
const ROW_X = 85; // where the ball splashes into a group row
const FRAME_LEFT = 60;
const CARD_W = 84; // stack card: 84 x 112 (3:4)
const PHOTO_CY = 140; // vertical centre of the stack
const BALL = 20;
const FIRST_TIMES = [0.23, 0.35, 0.62, 0.68, 0.86, 0.95];
/** Hold the stack this long to start rapid fire. */
const HOLD_MS = 450;
/** Time between photos while rapid fire keeps going. */
const RAPID_MS = 320;

type Pt = [number, number];
interface Flight {
  groupId: string;
  url: string;
  pts: Pt[];
  times: number[];
  dur: number;
  key: number;
}
/** The card that just left the stack, animating away. */
interface Ghost {
  url: string;
  dir: 'down' | 'up' | 'skip';
  key: number;
}

/**
 * The share picker: the photos waiting to be filed sit in a stack above a tunnel tree.
 * - Tap a group: the top photo slides away, rides the tunnel as a ball and splashes into
 *   that group, while the next photo rises to the top of the stack.
 * - Skip: the photo is thrown aside without saving (it stays in the phone's gallery).
 * - Hold the stack: rapid fire. Photos fly one after another into the last used group
 *   until you let go.
 * It never leaves on its own; the owner leaves with Done.
 */
@Component({
  selector: 'app-picker',
  imports: [NameSheet],
  templateUrl: './picker.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Picker implements OnDestroy {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  private readonly card = viewChild.required<ElementRef<HTMLElement>>('card');

  protected readonly current = computed<InboxItem | undefined>(() => this.store.inbox()[0]);

  /** Top 3 photos of the stack, top first. */
  protected readonly stack = computed(() =>
    this.store.inbox().slice(0, 3).map((item) => ({ id: item.id, url: this.urlOf(item) })),
  );

  // filing state
  protected readonly flight = signal<Flight | null>(null);
  protected readonly ghost = signal<Ghost | null>(null);
  protected readonly firing = signal(false);
  protected readonly noLast = signal(false);
  protected readonly landed = signal('');
  protected readonly splash = signal<Pt | null>(null);
  protected readonly toast = signal(false);
  protected readonly saved = signal(false);
  /** True while the top bar offers Undo for the last file or skip. */
  protected readonly undoable = signal(false);
  /** Collection id while the "new group" sheet is open. */
  protected readonly sheet = signal<string | null>(null);
  /** Phone Back closes the "New group" sheet first. */
  private readonly backClosesSheet = closeOnBack(() => {
    if (this.sheet() === null) return false;
    this.sheet.set(null);
    return true;
  });

  private timers: ReturnType<typeof setTimeout>[] = [];
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private rapidTimer: ReturnType<typeof setTimeout> | undefined;
  private holdFrom: Pt | null = null;
  private key = 0;
  private lastAction: { item: InboxItem; photo: Promise<Photo> | null } | null = null;
  /** Photo previews (object URLs), made only for the top of the stack and freed after use. */
  private readonly urls = new Map<string, string>();

  ngOnDestroy(): void {
    this.clearTimers();
    this.stopHold();
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls.clear();
  }

  private urlOf(item: InboxItem): string {
    let url = this.urls.get(item.id);
    if (!url) {
      url = URL.createObjectURL(item.blob);
      this.urls.set(item.id, url);
    }
    return url;
  }

  /** Frees a preview once its animations are over (a photo brought back by Undo gets a new one). */
  private freeLater(id: string, url: string): void {
    setTimeout(() => {
      if (this.urls.get(id) === url) this.urls.delete(id);
      URL.revokeObjectURL(url);
    }, 2500);
  }

  /** Takes the top photo off the stack and saves it into a group. */
  private take(groupId: string, dir: Ghost['dir']): string | null {
    const item = this.current();
    if (!item) return null;
    const url = this.urlOf(item);
    this.lastAction = { item, photo: this.store.file(item, groupId) };
    this.undoable.set(true);
    this.ghost.set({ url, dir, key: ++this.key });
    this.freeLater(item.id, url);
    this.saved.set(true);
    return url;
  }

  // ---- layout ---------------------------------------------------------

  protected readonly layout = computed(() => {
    let y = TREE_TOP;
    const cols = this.store.namedCollections().map((c) => {
      const groups = this.store.groupsOf(c.id);
      const top = y;
      y += ROW + groups.length * ROW;
      return { c, top, groups };
    });
    return { cols, height: y + 24 };
  });

  /** Centre y (card coordinates) of a group row and of its collection row. */
  private rowOf(groupId: string): { colY: number; rowY: number } | null {
    for (const col of this.layout().cols) {
      const j = col.groups.findIndex((g) => g.id === groupId);
      if (j >= 0) return { colY: col.top + ROW / 2, rowY: col.top + ROW + j * ROW + ROW / 2 };
    }
    return null;
  }

  protected readonly treeD = computed(() => {
    const cols = this.layout().cols;
    if (!cols.length) return '';
    const elbow = (x: number, y: number, to: number) => ` M${x} ${y - R} Q${x} ${y} ${x + R} ${y} H${to}`;
    const cy = (i: number) => cols[i].top + ROW / 2;
    const last = cols.length - 1;
    let d = `M${TRUNK_X} 0 V${cy(last) - R} Q${TRUNK_X} ${cy(last)} ${TRUNK_X + R} ${cy(last)} H40`;
    cols.forEach((col, i) => {
      if (i < last) d += elbow(TRUNK_X, cy(i), 40);
      const n = col.groups.length;
      if (!n) return;
      const gy = (j: number) => col.top + ROW + j * ROW + ROW / 2;
      const gl = gy(n - 1);
      d += ` M${GTRUNK_X} ${cy(i) + 14} V${gl - R} Q${GTRUNK_X} ${gl} ${GTRUNK_X + R} ${gl} H64`;
      for (let j = 0; j < n - 1; j++) d += elbow(GTRUNK_X, gy(j), 64);
    });
    return d;
  });

  protected readonly chuteD = `M${FRAME_LEFT + 8} ${PHOTO_CY} H${TRUNK_X + R} Q${TRUNK_X} ${PHOTO_CY} ${TRUNK_X} ${PHOTO_CY + R} V232`;

  protected readonly lastLabel = computed(() => this.store.label(this.store.lastGroupId()) || '—');

  protected readonly flyVars = computed(() => {
    const f = this.flight();
    if (!f) return {};
    const vars: Record<string, string> = { '--anim': 'pk-fly', '--dur': f.dur + 'ms' };
    f.pts.forEach(([x, y], k) => {
      vars['--x' + k] = x - BALL / 2 + 'px';
      vars['--y' + k] = y - BALL / 2 + 'px';
    });
    return vars;
  });

  // ---- tap a group: slide away, ride the tunnel, splash -------------------

  protected fileTo(groupId: string | null): void {
    const where = groupId ? this.rowOf(groupId) : null;
    if (!groupId || !where || !this.current() || this.firing()) return;

    // Bring the target row into view first; scrolling is locked during the flight.
    const card = this.card().nativeElement;
    const seen = where.rowY - card.scrollTop;
    if (seen < 40 || seen > card.clientHeight - 40) card.scrollTop = where.rowY - card.clientHeight / 2;
    const toRoot = (y: number) => card.offsetTop + y - card.scrollTop;
    const colY = toRoot(where.colY);
    const rowY = toRoot(where.rowY);

    const url = this.take(groupId, 'down');
    if (!url) return;

    const x0 = FRAME_LEFT + CARD_W / 2;
    const pts: Pt[] = [[x0, PHOTO_CY], [TRUNK_X, PHOTO_CY], [TRUNK_X, colY], [GTRUNK_X, colY], [GTRUNK_X, rowY], [ROW_X, rowY]];
    const dur = 1500;
    this.clearTimers();
    this.toast.set(false);
    this.landed.set('');
    this.flight.set({ groupId, url, pts, times: FIRST_TIMES, dur, key: this.key });
    const [x, y] = pts[pts.length - 1];
    this.timers = [
      setTimeout(() => {
        this.flight.set(null);
        this.splashAt(groupId, [x, y]);
      }, Math.round(dur * 0.955)),
    ];
  }

  /** Splash, blob, then the green strip. */
  private splashAt(groupId: string, at: Pt): void {
    this.landed.set(groupId);
    this.splash.set(at);
    this.timers.push(
      setTimeout(() => this.toast.set(true), 480),
      setTimeout(() => this.splash.set(null), 680),
    );
  }

  // ---- hold the stack: rapid fire into the last used group -------------------

  protected stackDown(e: PointerEvent): void {
    if (!this.current()) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.holdFrom = [e.clientX, e.clientY];
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => this.fire(true), HOLD_MS);
  }

  protected stackMove(e: PointerEvent): void {
    // A finger that wanders off before the hold starts is not a hold.
    if (this.holdFrom && !this.firing() && Math.hypot(e.clientX - this.holdFrom[0], e.clientY - this.holdFrom[1]) > 12) {
      this.stopHold();
    }
  }

  protected stackUp(): void {
    this.stopHold();
  }

  private fire(first: boolean): void {
    const groupId = this.store.lastGroupId();
    if (!groupId || !this.store.groupById(groupId)) {
      // Nothing used yet: flash the "Last used" bar.
      this.stopHold();
      this.noLast.set(true);
      navigator.vibrate?.([20, 60, 20]);
      setTimeout(() => this.noLast.set(false), 600);
      return;
    }
    if (!this.current()) {
      this.stopHold();
      return;
    }
    if (first) {
      this.clearTimers();
      this.flight.set(null);
      this.splash.set(null);
      this.firing.set(true);
    }
    this.take(groupId, 'up');
    navigator.vibrate?.(12);
    this.landed.set('');
    queueMicrotask(() => this.landed.set(groupId));
    this.toast.set(true);
    this.rapidTimer = setTimeout(() => this.fire(false), RAPID_MS);
  }

  private stopHold(): void {
    clearTimeout(this.holdTimer);
    clearTimeout(this.rapidTimer);
    this.holdFrom = null;
    this.firing.set(false);
  }

  // ---- bar, undo, groups, done ---------------------------------------------

  /** Skip button: the top photo is thrown aside without saving. */
  protected skip(): void {
    const item = this.current();
    if (!item || this.firing()) return;
    const url = this.urlOf(item);
    this.ghost.set({ url, dir: 'skip', key: ++this.key });
    this.freeLater(item.id, url);
    this.toast.set(false);
    this.lastAction = { item, photo: null };
    this.undoable.set(true);
    this.saved.set(true);
    void this.store.discard(item);
  }

  protected async undo(): Promise<void> {
    const last = this.lastAction;
    this.clearTimers();
    this.flight.set(null);
    this.toast.set(false);
    this.undoable.set(false);
    this.landed.set('');
    this.splash.set(null);
    this.lastAction = null;
    if (!last) return;
    if (last.photo) await this.store.unfile(last.item, last.photo);
    else await this.store.undiscard(last.item);
  }

  protected closeToast(): void {
    this.toast.set(false);
    this.undoable.set(false);
  }

  protected topAction(): void {
    if (this.undoable()) void this.undo();
    else this.fileTo(this.store.lastGroupId());
  }

  protected async addGroup(name: string): Promise<void> {
    const collectionId = this.sheet();
    this.sheet.set(null);
    if (collectionId) await this.store.addGroup(collectionId, name);
  }

  protected colorOf(groupId: string): string {
    return this.store.collectionById(this.store.groupById(groupId)?.collectionId ?? '')?.color.solid ?? '#3A4754';
  }

  protected done(): void {
    this.clearTimers();
    this.stopHold();
    this.nav.back();
  }

  private clearTimers(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }
}
