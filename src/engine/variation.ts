// Reflection followed by quarter turns, applied to the complete superko history.
export function transform(point: number, symmetry: number) {
  let x = point % 11,
    y = Math.floor(point / 11)
  if (symmetry & 4) x = 10 - x
  for (let i = symmetry & 3; i > 0; i--) [x, y] = [10 - y, x]
  return y * 11 + x
}

export function inverse(symmetry: number) {
  return symmetry & 4 ? symmetry : (4 - symmetry) & 3
}

// Use a separate draw per position. Replaying a prefix never consumes randomness.
export function openingDraw(seed: number, moves: Uint8Array) {
  let h = seed
  for (const i of moves) h = Math.imul(h ^ i, 16777619)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

// Both moves have survived four elimination rounds and the full final contest.
// These are network value and log-ranking gaps, not predicted point losses.
export function variedPoint(
  best: number,
  finalists: ArrayLike<number>,
  ply: number,
  master: boolean,
  draw: number,
) {
  if (ply >= 20 || finalists.length !== 4 || finalists[0] !== best) return best
  const q = Math.max(0, finalists[2])
  const gap = finalists[3]
  const cap = master ? 0.012 : 0.03
  // The learned centre prior dominates even when its rival has a better Q.
  // Only allow a neighbouring first move that wins on value after full search.
  if (ply === 0 && best === 60 && finalists[2] <= 0 && gap <= 7) {
    const x = finalists[1] % 11,
      y = Math.floor(finalists[1] / 11)
    if (Math.max(Math.abs(x - 5), Math.abs(y - 5)) === 1)
      return draw < (master ? 0.08 : 0.16) ? finalists[1] : best
  }
  const close = ply === 4 && q <= (master ? 0.004 : 0.025)
  if (q > cap || gap > (close ? (master ? 4 : 7) : master ? 3 : 4)) return best
  const rate = ply < 4 ? 1 : ply < 10 ? 0.7 : 0.3
  const probability = rate * (master ? 0.38 : 0.48) * Math.exp(-q / cap - gap / 5)
  return draw < probability ? finalists[1] : best
}
