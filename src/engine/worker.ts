import { CpuBatch } from './parallel'
import { levels, recommendationLevel } from './levels'
import { PolicyNet, Game, Frontier, initSync } from './generated/stone235'
import { createGPU } from './gpu'
import { Reviewer } from './review'
import type { Request, Reply, ReviewRequest, Inspect } from './protocol'

let cpu: CpuBatch
let initialized = false
let model: PolicyNet | undefined
let previous: Frontier | undefined
let gpu: Awaited<ReturnType<typeof createGPU>> | undefined
const checked = new Set<number>()
let starting = false
let startupBatches = 0
let requested = false

// Never hold the first move for adapter discovery or shader compilation.
// A worker owns a single device and at most one in-flight readback.
function network(useGPU: boolean) {
  const net = model!
  if (useGPU && !requested) {
    requested = true
    starting = true
    createGPU(net).then(
      (device) => {
        starting = false
        gpu = device
      },
      () => {
        starting = false
      },
    )
  }
  return net
}

async function evaluate(net: PolicyNet, x: Float32Array, parallel: boolean) {
  // Synchronous WASM can otherwise starve the adapter and shader callbacks
  // until the first search ends. Give them a chance between early batches.
  if (starting && startupBatches++ < 12) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  if (gpu) {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const y = await Promise.race([
        gpu.infer(x),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('GPU timeout')), 2000)
        }),
      ])
      // A driver may accept the pipeline but return invalid data.
      const size = x.length / 2420
      if (y.length !== size * 122 || !y.every(Number.isFinite))
        throw Error('Invalid network output')
      if (!checked.has(size)) {
        const expected = net.infer(x.subarray(0, 2420))
        if (expected.some((v, i) => v !== y[i])) throw Error('GPU and SIMD disagree')
        checked.add(size)
      }
      return y
    } catch {
      gpu?.destroy()
      gpu = undefined
    } finally {
      clearTimeout(timer)
    }
  }
  return parallel && !starting ? cpu.infer(net, x) : net.infer(x)
}

function positionSeed(moves: Uint8Array) {
  return moves.reduce((seed, i) => Math.imul(seed ^ i, 16777619), 0x235235) >>> 0
}

async function choose(game: Game, request: Request): Promise<number | undefined> {
  const { moves, opening, id, version } = request
  const difficulty = request.difficulty ?? recommendationLevel
  const level = levels[difficulty - 1]
  if (!level) throw Error('Unknown difficulty')
  const tree = game.halving(level.visits, level.temperature, positionSeed(moves))
  if (!tree) throw Error('Invalid position or budget')
  try {
    let recorded = 0
    if (opening) {
      tree.resume_opening(opening)
      recorded = tree.recorded_rounds()
      tree.attach((previous ??= new Frontier()))
    }
    let outputs: Float32Array = new Float32Array()
    while (tree.point() === undefined) {
      const inputs = tree.step(outputs)
      if (opening && tree.recorded_rounds() > recorded) {
        recorded = tree.recorded_rounds()
        // A pause or undo can stop this Worker before the next round ends.
        const data = tree.checkpoint(recorded)
        if (data.length)
          self.postMessage({
            id,
            version,
            type: 'checkpoint',
            data,
          } satisfies Reply)
      }
      if (inputs.length === 0) break
      const net = network(level.visits >= 4)
      outputs =
        inputs.length === 2420 ? net.infer(inputs) : await evaluate(net, inputs, level.visits >= 64)
    }
    if (opening && tree.rejected()) return choose(game, { ...request, opening: undefined })
    if (opening && previous && moves.length < 19) tree.keep(previous, 8192)
    const best = tree.point()
    // A book nomination is valid only after live search reproduces both
    // finalists and their scores. A stale record cannot force a move.
    const pair = request.alternative
    if (!opening || !pair || best !== pair[0]) return best
    const fresh = tree.finalists()
    return fresh.length === 4 && fresh.every((v, i) => v === pair[i]) ? fresh[1] : best
  } finally {
    tree.free()
  }
}

let reviewer: Reviewer | undefined
self.onmessage = async ({ data }: MessageEvent<Request | ReviewRequest | Inspect>) => {
  if (data.type === 'inspect') {
    self.postMessage(reviewer!.inspect(data))
    return
  }
  if (data.type === 'review') {
    // Replay runs in its own short-lived worker and never mutates the AI tree.
    initSync({ module: data.module })
    reviewer = new Reviewer(data)
    self.postMessage(reviewer.estimates())
    return
  }
  const { module, moves, id, version, type } = data
  if (!initialized) {
    initSync({ module })
    initialized = true
  }
  if (!model && type === 'search') {
    if (!data.weights) throw Error('Model unavailable')
    model = new PolicyNet(data.weights)
    cpu = new CpuBatch(module, data.weights)
  }
  const game = new Game(moves)
  try {
    const value = type === 'prove' ? game.winner() : await choose(game, data)
    if (value === undefined) throw Error('No legal move')
    self.postMessage({ id, version, type, value } satisfies Reply)
  } finally {
    game.free()
  }
}
