import { Capacitor } from '@capacitor/core';
import { CapacitorShareTarget } from '@capgo/capacitor-share-target';

/**
 * Android app (APK) only: photos shared from the phone's gallery arrive here.
 * The web version keeps using public/sw.js for this, so nothing happens in the browser.
 */
export async function listenForShares(onPhotos: (photos: Blob[]) => void): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await CapacitorShareTarget.addListener('shareReceived', async (event) => {
    const photos: Blob[] = [];
    for (const file of event.files ?? []) {
      if (file.mimeType && !file.mimeType.startsWith('image/')) continue;
      try {
        // convertFileSrc turns a phone file path (file:// or content://) into a URL the app can read.
        const res = await fetch(Capacitor.convertFileSrc(file.uri));
        const blob = await res.blob();
        if (blob.size) photos.push(blob);
      } catch {
        // Skip a file the phone would not hand over; the rest still arrive.
      }
    }
    if (photos.length) onPhotos(photos);
  });
}
