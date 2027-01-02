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
