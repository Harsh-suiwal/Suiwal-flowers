import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

/**
 * Android app only: the phone's status bar (time, notifications) and navigation bar.
 * The photo viewer hides them so nothing sits over the photo; a single tap shows them for a moment.
 * Swiping in from the top or bottom edge also brings them back for a moment (Android does that by itself).
 */
const native = () => Capacitor.isNativePlatform();
let peekTimer: ReturnType<typeof setTimeout> | undefined;

/** true = viewer open (bars hidden, light icons); false = back to normal (bars shown, dark icons). */
export function setImmersive(on: boolean): void {
  if (!native()) return;
  clearTimeout(peekTimer);
  if (on) {
    void SystemBars.setStyle({ style: SystemBarsStyle.Dark }).catch(() => undefined);
    void SystemBars.hide().catch(() => undefined);
  } else {
    void SystemBars.show().catch(() => undefined);
    void SystemBars.setStyle({ style: SystemBarsStyle.Light }).catch(() => undefined);
  }
}

/** Shows the bars for a few seconds, then hides them again (viewer only). */
export function peekBars(ms = 3000): void {
  if (!native()) return;
  clearTimeout(peekTimer);
  void SystemBars.show().catch(() => undefined);
  peekTimer = setTimeout(() => void SystemBars.hide().catch(() => undefined), ms);
}
