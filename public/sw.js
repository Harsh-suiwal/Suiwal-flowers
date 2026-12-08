/*
 * Service worker wrapper.
 * 1) Catches photos shared from the phone's Share sheet (POST /share-target),
 *    drops them into the IndexedDB "inbox" and opens the app with ?shared=1.
 * 2) Everything else is handled by Angular's own offline worker (ngsw-worker.js).
 * Keep DB_NAME / DB_VERSION / store names in sync with src/app/db.ts.
 */
const DB_NAME = 'catalog';
const DB_VERSION = 1;
const STORES = ['groups', 'photos', 'inbox'];

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function handleShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll('photos').filter((f) => f && typeof f !== 'string' && f.type.startsWith('image/'));
    if (files.length) {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('inbox', 'readwrite');
        const now = Date.now();
        files.forEach((file, i) => {
          tx.objectStore('inbox').put({
            id: now.toString(36) + '-' + i + '-' + Math.random().toString(36).slice(2),
            blob: new Blob([file], { type: file.type }),
            createdAt: now + i,
          });
        });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    }
  } catch (e) {
    console.error('Share failed', e);
  }
  return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.stopImmediatePropagation();
    event.respondWith(handleShare(event.request));
  }
});

importScripts('./ngsw-worker.js');
