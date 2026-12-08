import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/**
 * Android app (APK) only: takes over the phone's Back button so it moves through
 * the app's own screens instead of closing the app. Does nothing in the browser.
 */
export async function listenForBackButton(onBack: () => void): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await NativeApp.addListener('backButton', () => onBack());
}

/** Closes the Android app. */
export async function closeApp(): Promise<void> {
  if (Capacitor.isNativePlatform()) await NativeApp.exitApp();
}
