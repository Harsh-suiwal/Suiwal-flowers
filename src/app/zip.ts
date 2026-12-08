/**
 * Minimal ZIP (no compression, no libraries). Photos are already compressed WebP,
 * so "store" mode keeps them as they are. Limits: under 4 GB and 65,535 files.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();
const UTF8_FLAG = 0x0800;

interface Entry {
  name: Uint8Array;
  crc: number;
  size: number;
  offset: number;
}

/** Builds a zip piece by piece. Each add() returns the bytes to write next, so a big zip never sits in memory. */
export class ZipWriter {
  private entries: Entry[] = [];
  private offset = 0;

  add(path: string, data: Uint8Array): Uint8Array[] {
    const name = enc.encode(path);
    const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, UTF8_FLAG, true);
    h.setUint16(8, 0, true); // stored
    h.setUint16(10, 0, true);
    h.setUint16(12, 0x21, true); // 1980-01-01
    h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true);
    h.setUint16(28, 0, true);
    this.entries.push({ name, crc, size: data.length, offset: this.offset });
    this.offset += 30 + name.length + data.length;
    return [new Uint8Array(h.buffer), name, data];
  }

  /** The closing directory; write it last. */
  finish(): Uint8Array[] {
    const parts: Uint8Array[] = [];
    let size = 0;
    for (const e of this.entries) {
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, UTF8_FLAG, true);
      c.setUint16(10, 0, true);
      c.setUint16(12, 0, true);
      c.setUint16(14, 0x21, true);
      c.setUint32(16, e.crc, true);
      c.setUint32(20, e.size, true);
      c.setUint32(24, e.size, true);
      c.setUint16(28, e.name.length, true);
      c.setUint32(42, e.offset, true);
      parts.push(new Uint8Array(c.buffer), e.name);
      size += 46 + e.name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.entries.length, true);
    end.setUint16(10, this.entries.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, this.offset, true);
    parts.push(new Uint8Array(end.buffer));
    return parts;
  }
}

/** Reads a zip made by ZipWriter (or any stored, uncompressed zip) straight from the file, one entry at a time. */
export async function readZip(file: Blob): Promise<Map<string, Blob>> {
  const tailSize = Math.min(file.size, 22 + 65535);
  const tail = new DataView(await file.slice(file.size - tailSize).arrayBuffer());
  let at = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      at = i;
      break;
    }
  }
  if (at < 0) throw new Error('Not a zip file');
  const count = tail.getUint16(at + 10, true);
  const cdSize = tail.getUint32(at + 12, true);
  const cdOffset = tail.getUint32(at + 16, true);
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = new Map<string, Blob>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('Broken zip file');
    const method = cd.getUint16(p + 10, true);
    const size = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const offset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (method !== 0) throw new Error('Compressed zip files are not supported');
    const local = new DataView(await file.slice(offset, offset + 30).arrayBuffer());
    const start = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    out.set(name, file.slice(start, start + size));
  }
  return out;
}

/** Uint8Array -> base64, in chunks so big photos don't overflow the call stack. */
export function toBase64(parts: Uint8Array[]): string {
  let bin = '';
  for (const part of parts) {
    for (let i = 0; i < part.length; i += 0x8000) {
      bin += String.fromCharCode(...part.subarray(i, i + 0x8000));
    }
  }
  return btoa(bin);
}
