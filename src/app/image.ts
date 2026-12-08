/** Shrinks a photo and re-encodes it as WebP on the phone (falls back to the browser's default if WebP is missing). */
export async function toWebp(source: Blob, maxSide: number, quality = 0.82): Promise<{ blob: Blob; w: number; h: number }> {
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode photo'))), 'image/webp', quality),
  );
  return { blob, w, h };
}

/** Width and height of a photo without keeping it decoded. */
export async function imageSize(source: Blob): Promise<{ w: number; h: number }> {
  try {
    const bitmap = await createImageBitmap(source);
    const size = { w: bitmap.width, h: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { w: 3, h: 4 };
  }
}
