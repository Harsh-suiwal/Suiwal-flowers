import { ApplicationConfig, provideBrowserGlobalErrorListeners, isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';

/** True inside the Android app (APK). The APK already holds every file, so the offline worker is not needed there. */
const isNativeApp =
  typeof window !== 'undefined' &&
  !!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideServiceWorker('sw.js', {
      enabled: !isDevMode() && !isNativeApp,
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
