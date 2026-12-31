import { Game, PolicyNet, ReviewHeads } from './generated/stone235'
import type { Comment, Estimate, Inspect, ReviewRequest } from './protocol'

// Inference uses the same root features as a move search, without exploring
// any moves. Replay through Game to preserve superko and forced passes.
function evaluateReplay(moves: Uint8Array, model: PolicyNet, review: ReviewHeads): Estimate[] {
  const game = new Game([])
  const estimates: Estimate[] = []
  const batch = new Float32Array(16 * 2420)
  const signs: number[] = []
  function flush() {
    if (!signs.length) return
    const output = review.infer(model, batch.subarray(0, signs.length * 2420))
    for (const [j, sign] of signs.entries()) {
      const at = j * 186
      const score = expectation(output, at)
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
        estimates.push({
          margin: black - Math.floor(white),
          ownership,
          final: true,
        })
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
    game.free()
  }
}

function expectation(output: Float32Array, offset = 0) {
  let score = 0
  for (let k = 0; k < 65; k++) score += output[offset + k] * (k - 31.5)
  return score
}

// The review worker owns one model until cancellation or the end of the queue.
export class Reviewer {
  private model: PolicyNet
  private heads: ReviewHeads
  private moves: Uint8Array
  constructor(request: ReviewRequest) {
    this.moves = request.moves
    this.model = new PolicyNet(request.weights)
    this.heads = new ReviewHeads(request.heads)
  }
  estimates() {
    return evaluateReplay(this.moves, this.model, this.heads)
  }

  private choose(game: Game, budget: number) {
    const tree = game.halving(budget, 0, 1)!
    try {
      let x = tree.step([])
      while (x.length) x = tree.step(this.model.infer(x))
      const point = tree.point()
      if (point === undefined) throw Error('Missing review move')
      return point
    } finally {
      tree.free()
    }
  }

  private score(game: Game, side: number) {
    if (game.over()) {
      const [black, white] = game.scores()
      return (black - white) * (side === 1 ? 1 : -1)
    }
    const tree = game.halving(0, 0, 1)!
    try {
      return (
        expectation(this.heads.infer(this.model, tree.step([]))) * (game.player() === side ? 1 : -1)
      )
    } finally {
      tree.free()
    }
  }

  // Compare from the original mover's perspective even across forced passes.
  private branch(prefix: Uint8Array, point: number, deep: boolean) {
    const game = new Game(prefix)
    try {
      const side = game.player()
      if (!game.place(point)) throw Error('Illegal review move')
      const depth = deep ? 8 : 4
      let sum = 0
      for (let i = 1; i <= depth; i++) {
        if (!game.over() && !game.place(this.choose(game, deep ? 32 : 16)))
          throw Error('Illegal continuation')
        if (i === depth - 2 || i === depth) sum += this.score(game, side)
      }
      return sum / 2
    } finally {
      game.free()
    }
  }

  private exact(game: Game, played: number, prefix: Uint8Array): Comment | undefined {
    const side = game.player()
    const [best, point] = game.solve(160000)
    if (point === undefined || point >= 121) return
    if (point === played) return { point }
    const child = new Game(prefix)
    let result: number
    try {
      if (!child.place(played)) throw Error('Illegal replay')
      const [after] = child.solve(160000)
      if (after === undefined) return
      result = child.player() === side ? after : -after
    } finally {
      child.free()
    }
    const loss = (best - result) / 2
    if (loss <= 0) return { point: played }
    const grade = best > 0 ? (result < 0 ? '败着' : '可多得') : loss >= 2 ? '严重失误' : '失误'
    return { point, grade, loss }
  }

  inspect({ index, prior }: Inspect): Comment {
    const deep = prior?.pending !== undefined
    const prefix = this.moves.slice(0, index - 1)
    if (deep) prefix.forEach((x, i) => (prefix[i] = 120 - x))
    const orient = (x: number) => (deep ? 120 - x : x)
    const played = orient(this.moves[index - 1])
    const game = new Game(prefix)
    try {
      const empty = game.cells().reduce((sum, c) => sum + Number(!c), 0)
      if (empty <= 20 && !deep) {
        const solved = this.exact(game, played, prefix)
        if (solved) return solved
      }
      const best = this.choose(game, deep ? 256 : 128)
      const point = orient(best)
      if (index <= 10 || best === played) return { point }
      const actual = this.branch(prefix, played, deep)
      const gain = this.branch(prefix, best, deep) - actual
      if (gain < 0.5) return { point }
      if (!deep) return { point, pending: gain }
      // If the second search changed its mind, test the original suggestion
      // again on the rotated board before attributing any loss to it.
      const original = orient(prior.point)
      const verified = original === best ? gain : this.branch(prefix, original, true) - actual
      if (verified < 0.5) return { point }
      const loss = Math.min(prior.pending!, verified)
      const advice = { point: prior.point, loss }
      // A proven win takes precedence over a forecast of fewer points.
      const side = game.player()
      if (!game.place(played)) throw Error('Illegal replay')
      if (game.winner() === side) return { ...advice, grade: '可多得' }
      if (empty <= 20) return { ...advice, grade: '待确认' }
      const threshold = empty > 80 ? 1.5 : 1.25
      const grade =
        loss >= 2 ? '严重失误' : prior.pending! >= threshold && verified >= 1 ? '失误' : '疑问手'
      return { ...advice, grade }
    } finally {
      game.free()
    }
  }
}
