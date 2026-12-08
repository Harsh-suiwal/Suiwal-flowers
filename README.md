# Photo Catalog

An offline photo catalog app for Android. You show it to customers in person, and you use it to sort your own photos into **collections** and **groups**.
There's no server and no account. Every photo stays on the phone.

Built with Angular 21, Tailwind CSS 4 and Capacitor 9. It installs as a normal Android app (APK).

---

## Using the app

| Where | Do this | Result |
|---|---|---|
| Home | Tap a collection card | Opens its groups |
| Home | **Hold the brand name 1 s** | Edit mode: rename, add or delete collections, **Export** and **Import** |
| Any screen | **+** (top right) | Pick photos from the phone's gallery and sort them |
| Phone gallery | Share → this app | Same as **+** |
| Sorting screen | Tap a group | The top photo slides into that group |
| Sorting screen | **Hold the stack** | Rapid fire: photos go to the last used group until you let go |
| Sorting screen | **Skip** | Throw the photo aside without saving it (it stays in the gallery) |
| Sorting screen | **Undo** (top bar) | Brings back the last photo |
| Collection / Group | Hold the title 0.5 s | Rename it |
| Group | **Hold a photo 0.5 s** | Select several, then **Move** or **Delete** |
| Group | Grid button (top right) | 1 or 2 photos per row |
| Photo viewer | Swipe | Next or previous photo |
| Photo viewer | Double-tap / pinch | Zoom |
| Photo viewer | **Hold the photo** | Hide everything except the photo |
| Photo viewer | Single tap | Show the phone's status bar for 3 s |
| Photo viewer | Pull up from the bottom | Price and note panel, plus Delete |
| Anywhere | Phone **Back** | Closes sheets, goes back one screen, and asks before closing the app |

**Delete** only removes photos from the app. The originals in the phone's gallery are never touched.
A photo that's already in the app is skipped automatically, so you won't get duplicates.

### Moving to another phone
1. Old phone: hold the brand name, then **Export**. This makes one `.zip` file and opens the Share sheet (WhatsApp, Bluetooth, Drive…).
2. New phone: hold the brand name, then **Import**, and pick that file.
   It only adds what's missing and never overwrites anything.

---

## Settings

`src/app/site.config.json` is the only place to change the branding:

```json
{
  "brand": "Brand Name",
  "tagline": "Tagline here",
  "categories": ["Collection A", "Collection B", "Collection C", "Collection D"]
}
```

- `brand` is shown on Home **and** under the app icon. `npx cap sync android` copies it into Android's `strings.xml`.
- `categories` are only the **starting** collections. After the first launch, the phone keeps its own list, which you edit in edit mode.

---

## Developer setup (Windows, PowerShell)

Requirements: **Node 24 LTS**, and **Android Studio** with its built-in **JDK 21** (Gradle JDK = `jbr-21`).

```powershell
npm install
npm run build              # Angular build -> dist/flower-gallery/browser
npx cap sync android       # copy the web build + plugins into /android
```

Then do one of these:
- **Android Studio:** open the `android` folder, pick your phone (USB or wireless debugging), and press **Run ▶**.
- **Terminal APK:**
  ```powershell
  $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
  cd android; .\gradlew assembleDebug; cd ..
  # APK: android\app\build\outputs\apk\debug\app-debug.apk
  ```

Installing a new APK over the old one keeps the photos, as long as you keep the same app ID and build on the same PC (same debug key).

`ng serve` works in a laptop browser for UI work. Native-only features (Back button, Share, Export to file, hiding the system bars) do nothing there.

---

## Project structure

```
capacitor.config.ts        App ID, web folder, brand -> Android app name, SystemBars insets
src/app/
  site.config.json         Brand, tagline, starting collections
  config.ts                Reads the config, collection colours
  catalog.store.ts         All data: collections, groups, photos, stack (inbox), duplicates
  nav.store.ts             Screen stack + phone Back button handling (no router)
  db.ts                    Tiny IndexedDB helper (photos are stored here)
  image.ts                 Resize to WebP (full 1600 px, thumb 480 px)
  zip.ts / transfer.ts     Export / Import (.zip, no libraries)
  native-*.ts              Android-only bits: Back button, Share-in, system bars
  home/ collection/ group/ viewer/ picker/ name-sheet/ exit-dialog/   Screens and sheets
src/styles.css             Theme colours, safe-area variables, animations
public/sw.js               Web-only share target (browser version)
```

Rules the code follows: Angular standalone components, signals, `@if`/`@for`. Animations use only opacity and transform, so it runs smoothly on weak phones. There are no extra UI libraries.

### Where data lives
- Photos, groups and the stack: IndexedDB `catalog`, on the phone only.
- Collections list, last used group and grid choice: `localStorage` (`catalog.*` keys).
- Uninstalling the app or clearing its data **deletes everything**, so Export first.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Cannot find module '@capacitor/...'` | `npm install`, then build again |
| Android Studio: *Cannot find a Java installation … languageVersion=21* | Settings → Build Tools → Gradle → **Gradle JDK = jbr-21**, or add `org.gradle.java.installations.paths=C:/Program Files/Android/Android Studio/jbr` to `android/gradle.properties` |
| Changes don't show on the phone | `npm run build` → `npx cap sync android` → Run ▶ again |
| Red underline on `node:path` in `capacitor.config.ts` | `npm i -D @types/node` (editor only, the build is fine) |
| Export fails on Android 10 or older | Add `android:requestLegacyExternalStorage="true"` to `<application>` in `android/app/src/main/AndroidManifest.xml` |
