// Seeded random numbers for tests: the sibling's Lehmer generator (MINSTD), so a
// "random" input stream is the same on every run and every machine.

/**
 * @param {number} seed a positive integer
 * @returns {() => number} a generator of numbers in (0, 1)
 */
export function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}
