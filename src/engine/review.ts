import { Game, PolicyNet, ReviewHeads } from './generated/stone235'
import type { Estimate, ReviewRequest } from './protocol'

// Inference uses the same root features as a move search, without exploring
// any moves. Replay through Game to preserve superko and forced passes.
export function evaluateReplay({ moves, weights, heads }: ReviewRequest): Estimate[] {
  const game = new Game([])
  const model = new PolicyNet(weights)
  const review = new ReviewHeads(heads)
  const estimates: Estimate[] = []
  const batch = new Float32Array(16 * 2420)
  const signs: number[] = []
  function flush() {
    if (!signs.length) return
    const output = review.infer(model, batch.subarray(0, signs.length * 2420))
    for (const [j, sign] of signs.entries()) {
      const at = j * 186
      let score = 0
      for (let k = 0; k < 65; k++) score += output[at + k] * (k - 31.5)
      const ownership = output.subarray(at + 65, at + 186).map((x) => sign * x)
      // Convert the mover-relative internal margin (+1.5 for White)
      // to the black-relative scoreboard margin (+1 for White).
      estimates.push({ margin: sign * score + 0.5, ownership, final: false })
    }
    signs.length = 0
  }
  try {
    for (let i = 0; i <= moves.length; i++) {
      if (i && !game.place(moves[i - 1])) throw Error('Invalid replay')
      if (game.over()) {
        flush()
        const [black, white] = game.scores()
        const ownership = Float32Array.from(game.cells(), (p) => (p === 2 ? -1 : p))
        estimates.push({ margin: black - Math.floor(white), ownership, final: true })
        break
      }
      const root = game.halving(0, 0, 1)!
      try {
        const row = root.step([])
        if (row.length !== 2420) throw Error('Invalid replay input')
        batch.set(row, signs.length * 2420)
      } finally {
        root.free()
      }
      signs.push(game.player() === 1 ? 1 : -1)
      if (signs.length === 16) flush()
    }
    flush()
    return estimates
  } finally {
    review.free()
    model.free()
    game.free()
  }
}
