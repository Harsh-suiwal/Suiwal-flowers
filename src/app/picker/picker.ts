import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { CatalogStore, InboxItem, Photo } from '../catalog.store';
import { collectionById } from '../config';
import { imageSize } from '../image';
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
const FRAME_H = 112;
const PHOTO_CY = 140; // vertical centre of the photo frame
const BALL = 20;
const FIRST_TIMES = [0.23, 0.35, 0.62, 0.68, 0.86, 0.95];
const REDIRECT_TIMES = [0, 0.1, 0.45, 0.52, 0.8, 0.94];

type Pt = [number, number];
interface Flight {
  groupId: string;
  pts: Pt[];
  times: number[];
  anim: string;
  dur: number;
  start: number;
}

/**
 * The share picker: a photo sits in a frame above a tunnel tree.
 * Tap a group (or the "Last used" bar) and the photo is sucked into a ball that
 * slides down the tunnel and splashes into the group. Hold the photo to drag:
 * up = last used, down = carry the ball onto any group row.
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
  protected readonly photoUrl = signal('');
  protected readonly ratio = signal(3 / 4);

  // gesture state
  protected readonly press = signal(false);
  protected readonly dir = signal<'' | 'up' | 'down'>('');
  protected readonly dx = signal(0);
  protected readonly dy = signal(0);
  protected readonly fx = signal(0);
  protected readonly fy = signal(0);
  protected readonly hover = signal('');
  protected readonly peek = signal(false);

  // filing state
  protected readonly flight = signal<Flight | null>(null);
  protected readonly landed = signal('');
  protected readonly splash = signal<Pt | null>(null);
  protected readonly toast = signal(false);
  protected readonly saved = signal(false);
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
  private peekTimer: ReturnType<typeof setTimeout> | undefined;
  private startPt: Pt | null = null;
  private lastFiled: { item: InboxItem; photo: Promise<Photo> } | null = null;

  constructor() {
    effect((onCleanup) => {
      const item = this.current();
      if (!item) {
        this.photoUrl.set('');
        return;
      }
      const url = URL.createObjectURL(item.blob);
      this.photoUrl.set(url);
      void imageSize(item.blob).then(({ w, h }) => this.ratio.set(Math.min(4 / 3, Math.max(3 / 4, w / h))));
      onCleanup(() => setTimeout(() => URL.revokeObjectURL(url), 1500));
    });
  }

  ngOnDestroy(): void {
    this.clearTimers();
    clearTimeout(this.holdTimer);
    clearTimeout(this.peekTimer);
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
    const vars: Record<string, string> = { '--anim': f.anim, '--dur': f.dur + 'ms' };
    f.pts.forEach(([x, y], k) => {
      vars['--x' + k] = x - BALL / 2 + 'px';
      vars['--y' + k] = y - BALL / 2 + 'px';
    });
    return vars;
  });

  protected readonly photoCls = computed(() =>
    this.flight() || (this.press() && this.dir() === 'down') ? 'pk-suck' : this.landed() ? 'pk-back' : '',
  );
  protected readonly dist = computed(() => Math.hypot(this.dx(), this.dy()));
  protected readonly aimDeg = computed(() => Math.round((Math.atan2(this.dx(), -this.dy()) * 180) / Math.PI));
  protected readonly aimScale = computed(() => Math.min(1.4, 0.8 + this.dist() / 150));

  // ---- filing with the tunnel flight -----------------------------------

  protected fileTo(groupId: string | null): void {
    const item = this.current();
    const where = groupId ? this.rowOf(groupId) : null;
    if (!item || !groupId || !where) return;
    const card = this.card().nativeElement;
    let pts: Pt[];
    let times: number[];
    let anim: string;
    let dur: number;
    const now = Date.now();
    const f = this.flight();

    if (f) {
      // Change of mind mid-flight: only allowed while the ball is still in the main tunnel.
      const el = (now - f.start) / f.dur;
      if (el >= f.times[2] || groupId === f.groupId) return;
      const toRoot = (y: number) => card.offsetTop + y - card.scrollTop;
      const colY = toRoot(where.colY);
      const rowY = toRoot(where.rowY);
      const cur = posAt(f, el);
      if (colY < cur[1] - 1) return; // that branch is already behind the ball
      const pa: Pt = cur[0] > TRUNK_X + 0.5 ? [TRUNK_X, cur[1]] : cur;
      const d = Math.abs(cur[0] - TRUNK_X) + (colY - cur[1]) + 24 + (rowY - colY) + 35;
      pts = [cur, pa, [TRUNK_X, colY], [GTRUNK_X, colY], [GTRUNK_X, rowY], [ROW_X, rowY]];
      times = REDIRECT_TIMES;
      anim = f.anim === 'pk-flyA' ? 'pk-flyB' : 'pk-flyA';
      dur = Math.max(700, Math.round(d * 2.6));
    } else {
      // Bring the target row into view first; scrolling is locked during the flight.
      const seen = where.rowY - card.scrollTop;
      if (seen < 40 || seen > card.clientHeight - 40) card.scrollTop = where.rowY - card.clientHeight / 2;
      const toRoot = (y: number) => card.offsetTop + y - card.scrollTop;
      const colY = toRoot(where.colY);
      const rowY = toRoot(where.rowY);
      const x0 = FRAME_LEFT + (FRAME_H * this.ratio()) / 2;
      pts = [[x0, PHOTO_CY], [TRUNK_X, PHOTO_CY], [TRUNK_X, colY], [GTRUNK_X, colY], [GTRUNK_X, rowY], [ROW_X, rowY]];
      times = FIRST_TIMES;
      anim = 'pk-fly';
      dur = 1800;
    }

    this.clearTimers();
    this.flight.set({ groupId, pts, times, anim, dur, start: now });
    this.landed.set('');
    this.toast.set(false);
    const land = Math.round(dur * 0.955);
    const [x, y] = pts[pts.length - 1];
    this.timers = [
      setTimeout(() => {
        this.flight.set(null);
        this.landIn(item, groupId, [x, y]);
      }, land),
    ];
  }

  /** Photo arrives: save it, splash, blob, then the green strip. */
  private landIn(item: InboxItem, groupId: string, at: Pt): void {
    this.lastFiled = { item, photo: this.store.file(item, groupId) };
    this.landed.set(groupId);
    this.splash.set(at);
    this.saved.set(true);
    this.timers.push(
      setTimeout(() => this.toast.set(true), 480),
      setTimeout(() => this.splash.set(null), 680),
    );
  }

  protected async undo(): Promise<void> {
    const last = this.lastFiled;
    this.clearTimers();
    this.toast.set(false);
    this.landed.set('');
    this.splash.set(null);
    this.lastFiled = null;
    if (last) await this.store.unfile(last.item, last.photo);
  }

  protected topAction(): void {
    if (this.toast()) void this.undo();
    else this.fileTo(this.store.lastGroupId());
  }

  protected async addGroup(name: string): Promise<void> {
    const collectionId = this.sheet();
    this.sheet.set(null);
    if (collectionId) await this.store.addGroup(collectionId, name);
  }

  protected colorOf(groupId: string): string {
    return collectionById(this.store.groupById(groupId)?.collectionId ?? '')?.color.solid ?? '#3A4754';
  }

  protected done(): void {
    this.clearTimers();
    this.nav.back();
  }

  // ---- hold and drag ---------------------------------------------------

  protected down(e: PointerEvent): void {
    if (!this.current() || this.flight()) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.startPt = [e.clientX, e.clientY];
    this.dx.set(0);
    this.dy.set(0);
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      this.press.set(true);
      this.dir.set('');
      navigator.vibrate?.(15);
    }, 350);
    clearTimeout(this.peekTimer);
    if (this.ratio() > 1) {
      this.peekTimer = setTimeout(() => {
        if (this.startPt && this.dist() <= 12) {
          this.peek.set(true);
          this.press.set(false);
        }
      }, 1000);
    }
  }

  protected move(e: PointerEvent): void {
    if (!this.startPt || this.peek()) return;
    const dx = e.clientX - this.startPt[0];
    const dy = e.clientY - this.startPt[1];
    if (!this.press()) {
      if (Math.hypot(dx, dy) > 10) {
        clearTimeout(this.holdTimer);
        clearTimeout(this.peekTimer);
        this.startPt = null;
      }
      return;
    }
    if (Math.hypot(dx, dy) > 12) clearTimeout(this.peekTimer);
    const dir = dy < -12 ? 'up' : dy > 12 ? 'down' : '';
    this.dir.set(dir);
    this.dx.set(dx);
    this.dy.set(dy);
    this.fx.set(e.clientX);
    this.fy.set(e.clientY);
    if (dir === 'down') {
      const card = this.card().nativeElement;
      if (e.clientY > window.innerHeight - 56) card.scrollTop += 10;
      else if (e.clientY < card.offsetTop + 40) card.scrollTop -= 10;
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-group]');
      this.hover.set(row?.getAttribute('data-group') ?? '');
    } else {
      this.hover.set('');
    }
  }

  protected up(): void {
    clearTimeout(this.holdTimer);
    clearTimeout(this.peekTimer);
    this.startPt = null;
    const press = this.press();
    const dir = this.dir();
    const dy = this.dy();
    const hover = this.hover();
    this.resetGesture();
    if (this.peek()) {
      this.peek.set(false);
      return;
    }
    if (!press) return;
    if (dir === 'up' && dy < -30) {
      this.fileTo(this.store.lastGroupId());
      return;
    }
    const item = this.current();
    if (dir === 'down' && hover && item) {
      const row = document.querySelector(`[data-group="${hover}"]`)?.getBoundingClientRect();
      this.clearTimers();
      this.toast.set(false);
      this.landIn(item, hover, [ROW_X, row ? row.top + row.height / 2 : 0]);
    }
  }

  protected cancel(): void {
    clearTimeout(this.holdTimer);
    clearTimeout(this.peekTimer);
    this.startPt = null;
    this.peek.set(false);
    this.resetGesture();
  }

  private resetGesture(): void {
    this.press.set(false);
    this.dir.set('');
    this.dx.set(0);
    this.dy.set(0);
    this.hover.set('');
  }

  private clearTimers(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }
}

/** Where the ball is along its path at a fraction (0..1) of the flight. */
function posAt(f: Flight, el: number): Pt {
  const T = f.times;
  const Q = f.pts;
  if (el <= T[0]) return Q[0];
  for (let k = 1; k < T.length; k++) {
    if (el <= T[k]) {
      const t = (el - T[k - 1]) / (T[k] - T[k - 1]);
      return [Q[k - 1][0] + (Q[k][0] - Q[k - 1][0]) * t, Q[k - 1][1] + (Q[k][1] - Q[k - 1][1]) * t];
    }
  }
  return Q[Q.length - 1];
}
