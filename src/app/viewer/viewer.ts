import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { CatalogStore, Photo } from '../catalog.store';
import { peekBars, setImmersive } from '../native-bars';
import { NavStore, closeOnBack } from '../nav.store';

/** How far (px) the finger must pull up before the panel opens on release. */
const PULL = 160;
/** How far (px) the panel must be dragged down before it closes on release. */
const CLOSE = 90;
const MAX_ZOOM = 4;
const TAP_ZOOM = 2.5;

interface Pt {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

/**
 * Full-screen viewer.
 * - Swipe left/right: one photo per swipe, never resting between two (scroll-snap + settle).
 * - Double-tap or pinch to zoom, drag to look around. Swipe and pull are off while zoomed.
 * - Pull up from the lower part of the screen: a circle fills white to blue; let go when full to open
 *   the price and note panel. Drag the panel down to put it away.
 * - After the last photo, a card offers the next group. Nothing moves on by itself.
 */
@Component({
  selector: 'app-viewer',
  templateUrl: './viewer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Viewer implements OnDestroy {
  protected readonly store = inject(CatalogStore);
  protected readonly nav = inject(NavStore);
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');
  private readonly priceField = viewChild<ElementRef<HTMLInputElement>>('priceField');

  protected readonly groupId = computed(() => {
    const s = this.nav.screen();
    return s.name === 'viewer' ? s.groupId : '';
  });
  protected readonly group = computed(() => this.store.groupById(this.groupId()));
  protected readonly photos = computed(() => this.store.photosOf(this.groupId()));
  protected readonly index = signal(0);
  protected readonly atEnd = computed(() => this.index() >= this.photos().length);
  protected readonly current = computed<Photo | undefined>(() => this.photos()[this.index()]);
  protected readonly moving = signal(false);

  /** Progress segments at the top (one thin bar when there are many photos). */
  protected readonly segments = computed(() => {
    const n = this.photos().length;
    return n > 40 ? [] : Array.from({ length: n }, (_, i) => i <= this.index());
  });
  protected readonly progress = computed(() => Math.min(1, (this.index() + 1) / Math.max(1, this.photos().length)));

  protected readonly nextGroup = computed(() => {
    const g = this.group();
    if (!g) return undefined;
    const list = this.store.groupsOf(g.collectionId);
    return list[list.findIndex((x) => x.id === g.id) + 1];
  });
  protected readonly nextCover = computed(() => {
    const n = this.nextGroup();
    return n ? this.store.photosOf(n.id).slice(0, 2) : [];
  });

  // ---- zoom ----
  protected readonly zoom = signal({ z: 1, tx: 0, ty: 0, anim: false });
  protected readonly zoomed = computed(() => this.zoom().z > 1);
  protected readonly zoomTf = computed(() => {
    const { z, tx, ty } = this.zoom();
    return z > 1 ? `translate(${tx}px, ${ty}px) scale(${z})` : 'none';
  });

  // ---- pull-up circle and panel ----
  protected readonly pull = signal<number | null>(null);
  protected readonly panel = signal(false);
  /** Phone Back closes the price and note panel first. */
  private readonly backClosesPanel = closeOnBack(() => {
    if (!this.panel()) return false;
    this.closePanel();
    return true;
  });
  protected readonly sheetY = signal(0);
  protected readonly sheetAnim = signal(false);
  /** Price edit steps: 0 pencil, 1 "Change", 2 editing with "Sure?". */
  protected readonly stage = signal<0 | 1 | 2>(0);
  protected readonly draft = signal('');
  protected readonly priceText = computed(() => {
    const p = this.current()?.price;
    return p ? `₹ ${Number(p).toLocaleString('en-IN')}` : '';
  });

  private readonly ptrs = new Map<number, Pt>();
  private drag: { x: number; y: number; vertical: boolean; canPull: boolean } | null = null;
  private pinch: { d0: number; z0: number; tx0: number; ty0: number } | null = null;
  private pan: { x: number; y: number; tx0: number; ty0: number } | null = null;
  private lastTap: { t: number; x: number; y: number } | null = null;
  private sheetDrag: { y: number; on: boolean; el: HTMLElement; id: number } | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private notePending: { id: string; text: string } | null = null;
  private singleTapTimer: ReturnType<typeof setTimeout> | undefined;
  /** True while a finger rests on the photo: everything but the photo fades away. */
  protected readonly holding = signal(false);
  private holdTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // Full screen: hide the phone's status and navigation bars while viewing.
    setImmersive(true);
    const s = this.nav.screen();
    this.index.set(s.name === 'viewer' ? s.index : 0);
    afterNextRender(() => {
      const el = this.strip().nativeElement;
      el.scrollLeft = this.index() * el.clientWidth;
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.singleTapTimer);
    clearTimeout(this.holdTimer);
    setImmersive(false);
    clearTimeout(this.settleTimer);
    clearTimeout(this.armTimer);
    this.flushNote();
  }

  // ---- swiping ---------------------------------------------------------

  protected onScroll(): void {
    const el = this.strip().nativeElement;
    const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (i !== this.index()) this.showIndex(i);
    // Whatever stops the strip, land on a whole photo.
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.settle(), 140);
  }

  private settle(): void {
    if (this.ptrs.size) return;
    const el = this.strip().nativeElement;
    const w = Math.max(1, el.clientWidth);
    const i = Math.max(0, Math.min(this.photos().length, Math.round(el.scrollLeft / w)));
    if (Math.abs(el.scrollLeft - i * w) > 1) el.scrollTo({ left: i * w, behavior: 'smooth' });
  }

  private showIndex(i: number): void {
    this.flushNote();
    this.index.set(i);
    this.stage.set(0);
    this.deleteArmed.set(false);
    this.zoom.set({ z: 1, tx: 0, ty: 0, anim: false });
  }

  protected openNext(): void {
    const next = this.nextGroup();
    if (!next) return;
    this.nav.swap([
      { name: 'group', id: next.id },
      { name: 'viewer', groupId: next.id, index: 0 },
    ]);
    this.showIndex(0);
    this.strip().nativeElement.scrollLeft = 0;
  }

  /** From the end card when there is no next group: back to the collection. */
  protected toCollection(): void {
    this.nav.back(2);
  }

  // ---- touch: pull up, pinch, pan, double-tap --------------------------

  protected down(e: PointerEvent): void {
    if (this.panel() || (e.target as Element).closest('button')) return;
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    clearTimeout(this.holdTimer);
    if (this.ptrs.size === 1) this.holdTimer = setTimeout(() => this.holding.set(true), 300);
    if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      const z = this.zoom();
      this.drag = null;
      this.pan = null;
      this.pull.set(null);
      this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: z.z, tx0: z.tx, ty0: z.ty };
      return;
    }
    if (this.zoomed()) {
      const z = this.zoom();
      this.pan = { x: e.clientX, y: e.clientY, tx0: z.tx, ty0: z.ty };
      return;
    }
    const h = (e.currentTarget as HTMLElement).clientHeight;
    this.drag = { x: e.clientX, y: e.clientY, vertical: false, canPull: !this.atEnd() && e.clientY > h * 0.45 };
  }

  protected move(e: PointerEvent): void {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    // Moving the finger is a swipe or pan, not a hold.
    if (!this.holding() && Math.hypot(p.x - p.sx, p.y - p.sy) > 10) clearTimeout(this.holdTimer);

    if (this.pinch) {
      if (this.ptrs.size < 2) return;
      const [a, b] = [...this.ptrs.values()];
      const P = this.pinch;
      const z = Math.max(1, Math.min(MAX_ZOOM, (P.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / P.d0));
      const t = this.clamp(z, (P.tx0 * z) / P.z0, (P.ty0 * z) / P.z0);
      this.zoom.set({ z, ...t, anim: false });
      return;
    }
    if (this.pan) {
      const t = this.clamp(this.zoom().z, this.pan.tx0 + e.clientX - this.pan.x, this.pan.ty0 + e.clientY - this.pan.y);
      this.zoom.set({ z: this.zoom().z, ...t, anim: false });
      return;
    }
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.vertical) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        this.drag = null; // sideways: the strip scrolls by itself
        return;
      }
      if (dy < -10 && d.canPull) d.vertical = true;
      else return;
    }
    const pull = Math.max(0, Math.min(1, -dy / PULL));
    if (pull === 1 && this.pull() !== 1) navigator.vibrate?.(15);
    this.pull.set(pull);
  }

  protected up(e: PointerEvent): void {
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    clearTimeout(this.holdTimer);
    const held = this.holding();
    this.holding.set(false);

    if (this.pinch) {
      if (this.ptrs.size < 2) {
        this.pinch = null;
        this.lastTap = null;
        if (this.zoom().z < 1.1) this.zoom.set({ z: 1, tx: 0, ty: 0, anim: true });
      }
      return;
    }

    const d = this.drag;
    this.drag = null;
    this.pan = null;
    if (d?.vertical) {
      if (this.pull() === 1) this.openPanel();
      this.pull.set(null);
      this.lastTap = null;
      return;
    }
    this.pull.set(null);

    const tap = !held && !!p && Math.hypot(p.x - p.sx, p.y - p.sy) < 12;
    if (!tap || !p) {
      this.lastTap = null;
      return;
    }
    const now = Date.now();
    const last = this.lastTap;
    clearTimeout(this.singleTapTimer);
    if (last && now - last.t < 300 && Math.hypot(last.x - p.x, last.y - p.y) < 30) {
      this.lastTap = null;
      this.toggleZoom(p.x, p.y);
    } else {
      this.lastTap = { t: now, x: p.x, y: p.y };
      // A single tap (no second tap follows) shows the phone's bars for a moment.
      this.singleTapTimer = setTimeout(() => peekBars(), 320);
    }
  }

  protected cancel(e: PointerEvent): void {
    this.ptrs.delete(e.pointerId);
    clearTimeout(this.holdTimer);
    this.holding.set(false);
    this.drag = null;
    this.pan = null;
    this.pinch = null;
    this.pull.set(null);
  }

  private toggleZoom(x: number, y: number): void {
    if (this.atEnd()) return;
    if (this.zoomed()) {
      this.zoom.set({ z: 1, tx: 0, ty: 0, anim: true });
      return;
    }
    const el = this.strip().nativeElement;
    const r = el.getBoundingClientRect();
    const ox = x - (r.left + r.width / 2);
    const oy = y - (r.top + r.height / 2);
    const t = this.clamp(TAP_ZOOM, -(TAP_ZOOM - 1) * ox, -(TAP_ZOOM - 1) * oy);
    this.zoom.set({ z: TAP_ZOOM, ...t, anim: true });
  }

  /** Keeps the zoomed photo's edges from leaving the screen edges. */
  private clamp(z: number, tx: number, ty: number): { tx: number; ty: number } {
    const p = this.current();
    const el = this.strip().nativeElement;
    if (!p) return { tx: 0, ty: 0 };
    const W = el.clientWidth;
    const H = el.clientHeight;
    const fit = Math.min(1, W / p.w, H / p.h);
    const mx = Math.max(0, (p.w * fit * z - W) / 2);
    const my = Math.max(0, (p.h * fit * z - H) / 2);
    return { tx: Math.max(-mx, Math.min(mx, tx)), ty: Math.max(-my, Math.min(my, ty)) };
  }

  // ---- panel ------------------------------------------------------------

  private openPanel(): void {
    this.stage.set(0);
    this.deleteArmed.set(false);
    this.sheetY.set(0);
    this.sheetAnim.set(false);
    this.panel.set(true);
  }

  protected closePanel(): void {
    this.flushNote();
    this.sheetAnim.set(true);
    this.sheetY.set(window.innerHeight);
    setTimeout(() => {
      this.panel.set(false);
      this.stage.set(0);
      this.sheetY.set(0);
      this.sheetAnim.set(false);
    }, 220);
  }

  protected sheetDown(e: PointerEvent): void {
    e.stopPropagation();
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.sheetDrag = { y: e.clientY, on: false, el: e.currentTarget as HTMLElement, id: e.pointerId };
  }

  protected sheetMove(e: PointerEvent): void {
    const d = this.sheetDrag;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dy) < 6) return;
      d.on = true;
      d.el.setPointerCapture?.(d.id); // only once it is a real drag, so taps still reach buttons
    }
    this.sheetAnim.set(false);
    this.sheetY.set(Math.max(0, dy));
  }

  protected sheetUp(): void {
    const d = this.sheetDrag;
    this.sheetDrag = null;
    if (!d?.on) return;
    if (this.sheetY() > CLOSE) this.closePanel();
    else {
      this.sheetAnim.set(true);
      this.sheetY.set(0);
    }
  }

  // ---- price: pencil -> Change -> Sure? -----------------------------------

  protected toChange(): void {
    this.stage.set(1);
  }

  protected toEdit(): void {
    this.draft.set(this.current()?.price ?? '');
    this.stage.set(2);
    setTimeout(() => this.priceField()?.nativeElement.focus());
  }

  protected onDraft(field: HTMLInputElement): void {
    const digits = field.value.replace(/\D/g, '').slice(0, 9);
    field.value = digits;
    this.draft.set(digits);
  }

  protected async sure(): Promise<void> {
    const p = this.current();
    this.stage.set(0);
    if (p) await this.store.updatePhoto(p.id, { price: this.draft() || undefined });
  }

  // ---- note (saved while typing) ---------------------------------------

  protected onNote(text: string): void {
    const p = this.current();
    if (!p) return;
    this.notePending = { id: p.id, text };
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.flushNote(), 500);
  }

  protected flushNote(): void {
    clearTimeout(this.noteTimer);
    const n = this.notePending;
    this.notePending = null;
    if (n) void this.store.updatePhoto(n.id, { note: n.text });
  }

  // ---- delete: Delete -> Sure? (from the panel) -----------------------------

  /** True after the first tap on Delete; goes back by itself after 3 seconds. */
  protected readonly deleteArmed = signal(false);
  private armTimer: ReturnType<typeof setTimeout> | undefined;

  protected armDelete(): void {
    this.deleteArmed.set(true);
    clearTimeout(this.armTimer);
    this.armTimer = setTimeout(() => this.deleteArmed.set(false), 3000);
  }

  protected async deleteNow(): Promise<void> {
    clearTimeout(this.armTimer);
    this.deleteArmed.set(false);
    const photo = this.current();
    if (!photo) return;
    this.notePending = null;
    clearTimeout(this.noteTimer);
    this.panel.set(false);
    this.stage.set(0);
    this.sheetY.set(0);
    navigator.vibrate?.(20);
    await this.store.removePhoto(photo.id);
    if (!this.photos().length) {
      this.nav.back();
      return;
    }
    // Stay on the same spot: the next photo slides in (or the previous one if this was the last).
    const i = Math.min(this.index(), this.photos().length - 1);
    this.showIndex(i);
    const el = this.strip().nativeElement;
    el.scrollLeft = i * el.clientWidth;
  }

  // ---- owner: move -------------------------------------------------------

  protected async moveTo(groupId: string): Promise<void> {
    const photo = this.current();
    this.moving.set(false);
    if (!photo || groupId === this.groupId()) return;
    await this.store.movePhoto(photo.id, groupId);
    if (!this.photos().length) this.nav.back();
    else this.index.update((i) => Math.min(i, this.photos().length - 1));
  }
}
