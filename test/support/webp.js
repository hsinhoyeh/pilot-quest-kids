// A WebP header reader for the imagery budget test, written from the container spec (RIFF,
// "WEBP", then a VP8 / VP8L / VP8X chunk), independent of the bake tool, which checks its output
// by decoding it in a browser instead.

/**
 * The canvas size a WebP file declares, or null when the bytes are not a WebP file.
 * @param {Uint8Array} b
 * @returns {{ width: number; height: number; chunk: 'VP8 ' | 'VP8L' | 'VP8X' } | null}
 */
export function webpSize(b) {
  const ascii = (/** @type {number} */ at, /** @type {number} */ n) => String.fromCharCode(...b.subarray(at, at + n));
  if (b.length < 30 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP') return null;
  const riffSize = (b[4] ?? 0) | ((b[5] ?? 0) << 8) | ((b[6] ?? 0) << 16) | ((b[7] ?? 0) << 24);
  if (riffSize + 8 !== b.length) return null; // the RIFF size covers the whole file after its first 8 bytes
  const chunk = ascii(12, 4);
  const u = (/** @type {number} */ i) => b[i] ?? 0;
  if (chunk === 'VP8 ') {
    // Frame header: 3-byte frame tag, the start code 9d 01 2a, then 14-bit width and height (2 scale bits each).
    if (u(23) !== 0x9d || u(24) !== 0x01 || u(25) !== 0x2a) return null;
    return { width: (u(26) | (u(27) << 8)) & 0x3fff, height: (u(28) | (u(29) << 8)) & 0x3fff, chunk };
  }
  if (chunk === 'VP8L') {
    if (u(20) !== 0x2f) return null; // the lossless signature byte
    const bits = u(21) | (u(22) << 8) | (u(23) << 16) | (u(24) << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, chunk };
  }
  if (chunk === 'VP8X') {
    return { width: (u(24) | (u(25) << 8) | (u(26) << 16)) + 1, height: (u(27) | (u(28) << 8) | (u(29) << 16)) + 1, chunk };
  }
  return null;
}

/**
 * The chunks of a WebP file after its 12-byte RIFF header, in order: each chunk is a FourCC, a
 * little-endian 32-bit payload size, the payload, and one pad byte when the size is odd. Null when
 * the bytes are not a whole WebP file.
 * @param {Uint8Array} b
 * @returns {{ fourcc: string; data: Uint8Array }[] | null}
 */
export function webpChunkList(b) {
  const ascii = (/** @type {number} */ at) => String.fromCharCode(...b.subarray(at, at + 4));
  const u32 = (/** @type {number} */ at) => ((b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16) | ((b[at + 3] ?? 0) << 24)) >>> 0;
  if (b.length < 12 || ascii(0) !== 'RIFF' || ascii(8) !== 'WEBP' || u32(4) + 8 !== b.length) return null;
  /** @type {{ fourcc: string; data: Uint8Array }[]} */
  const out = [];
  let at = 12;
  while (at < b.length) {
    const size = u32(at + 4);
    if (at + 8 + size > b.length) return null;
    out.push({ fourcc: ascii(at), data: b.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  return out;
}
