import type { CapacitorConfig } from '@capacitor/cli';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The brand name comes from src/app/site.config.json, the single place to change it.
 * Every `npx cap sync android` also copies it into the Android app name (the label under the icon).
 */
const root = process.cwd();
const site = JSON.parse(readFileSync(join(root, 'src/app/site.config.json'), 'utf8')) as { brand: string };

const stringsFile = join(root, 'android/app/src/main/res/values/strings.xml');
if (existsSync(stringsFile)) {
  // Android text rules: escape & < and apostrophes.
  const name = site.brand.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, "\\'");
  const before = readFileSync(stringsFile, 'utf8');
  const after = before.replace(
    /(<string name="(?:app_name|title_activity_main)">)[^<]*(<\/string>)/g,
    (_m, open: string, close: string) => `${open}${name}${close}`,
  );
  if (after !== before) writeFileSync(stringsFile, after);
}

const config: CapacitorConfig = {
  appId: 'com.brandname.catalog',
  appName: site.brand,
  webDir: 'dist/flower-gallery/browser',
  plugins: {
    // Gives the web page the real status bar / navigation bar sizes (see --safe-top in styles.css).
    SystemBars: { insetsHandling: 'css' },
  },
};

export default config;
