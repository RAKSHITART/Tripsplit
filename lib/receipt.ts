export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
export type ImageKind = { ext: "jpg" | "png" | "webp"; mime: string };
/** Decide the file type from its BYTES (never trust the browser's file name or MIME type). */
export function sniffImage(b: Uint8Array): ImageKind | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return { ext: "png", mime: "image/png" };
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}

const u32be = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
const u32le = (b: Uint8Array, i: number) => ((b[i + 3]! << 24) | (b[i + 2]! << 16) | (b[i + 1]! << 8) | b[i]!) >>> 0;
const text = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** PNG: every chunk fits, it starts with IHDR, has image data, and IEND is the very last thing in the file. */
function completePng(b: Uint8Array): boolean {
  let i = 8, data = false;
  while (i + 12 <= b.length) {
    const len = u32be(b, i), type = text(b, i + 4, 4), next = i + 12 + len;
    if (next > b.length || (i === 8 && (type !== "IHDR" || len !== 13))) return false;
    if (type === "IDAT") data = true;
    if (type === "IEND") return data && next === b.length;
    i = next;
  }
  return false;
}
/** WebP: the RIFF length matches the file size and the first chunk is an image chunk. */
const completeWebp = (b: Uint8Array) => b.length >= 20 && u32le(b, 4) + 8 === b.length && ["VP8 ", "VP8L", "VP8X"].includes(text(b, 12, 4));

/** The only EXIF we keep: which way up the photo is. Without it, phone photos would show sideways. */
function orientationOnly(seg: Uint8Array): Uint8Array | null {
  if (seg.length < 18 || text(seg, 4, 6) !== "Exif\0\0") return null;
  const t = seg.subarray(10), le = t[0] === 0x49;
  const u16 = (i: number) => (le ? t[i]! | (t[i + 1]! << 8) : (t[i]! << 8) | t[i + 1]!);
  const dir = le ? u32le(t, 4) : u32be(t, 4);
  if (dir + 2 > t.length) return null;
  for (let n = 0, i = dir + 2; n < u16(dir) && i + 12 <= t.length; n++, i += 12) {
    const value = u16(i + 8);
    if (u16(i) === 0x0112 && value >= 2 && value <= 8)
      return Uint8Array.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0]);
  }
  return null;
}
/** JPEG: walks the file up to its end-of-image marker. Drops EXIF/GPS, XMP, IPTC, comments and anything appended after the end. Null if not complete. */
function cleanJpeg(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2, frame = false, scan = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]!;
    if (m === 0xff) { i++; continue; }                                   // padding
    if (m === 0xd9) {
      if (!frame || !scan) return null;
      parts.push(b.subarray(i, i + 2));
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    }
    if (i + 4 > b.length) return null;
    const len = (b[i + 2]! << 8) | b[i + 3]!; let end = i + 2 + len;
    if (len < 2 || end > b.length) return null;
    const seg = b.subarray(i, end);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) frame = true;
    if (m === 0xda) {                                                    // the compressed picture follows the scan header
      scan = true;
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1]! >= 0xd0 && b[end + 1]! <= 0xd7))) end++;
      parts.push(b.subarray(i, end));
    } else if (m === 0xe1) { const o = orientationOnly(seg); if (o) parts.push(o); }
    else if (!(m === 0xfe || (m >= 0xe3 && m <= 0xed) || m === 0xef || (m === 0xe2 && text(b, i + 4, 11) !== "ICC_PROFILE"))) parts.push(seg);
    i = end;
  }
  return null;
}
/** The one check used for every uploaded receipt: right magic bytes AND a complete file of that type. Returns the bytes to store.
 *  This checks the file's structure; it does not decode the pixels. */
export function checkImage(b: Uint8Array): { bytes: Uint8Array; kind: ImageKind } | null {
  const kind = sniffImage(b); if (!kind) return null;
  if (kind.ext === "jpg") { const bytes = cleanJpeg(b); return bytes ? { bytes, kind } : null; }
  return (kind.ext === "png" ? completePng(b) : completeWebp(b)) ? { bytes: b, kind } : null;
}
