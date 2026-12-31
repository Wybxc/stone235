// Recompute the existing coverage plan with the current model and engine.
// This offline command is intentionally separate from the website build.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { once } from 'node:events'
import { bookMagic, unpackBook } from '../src/engine/book-format.ts'
import { Game, initSync, PolicyNet } from '../src/engine/generated/stone235.js'
import { searchSignature } from './openings.ts'

function compute(net, key, depth, compare) {
  const [exponent, ...moves] = Buffer.from(key, 'latin1')
  if (![10, 16].includes(exponent) || depth < 1 || depth > 4) throw Error('Invalid opening plan')
  const game = new Game(moves)
  const tree = game.halving(2 ** exponent, 0, 1)
  try {
    if (!tree) throw Error('Invalid opening position')
    tree.resume_opening([])
    let output = []
    while (compare || tree.recorded_rounds() < depth) {
      const input = tree.step(output)
      if (tree.point() !== undefined || (!compare && tree.recorded_rounds() >= depth)) break
      if (!input.length) throw Error('Opening ended before the requested round')
      output = net.infer(input)
    }
    const checkpoint = tree.checkpoint(depth)
    if (!compare) return checkpoint
    const [a, b, q, gap] = tree.finalists()
    if (![q, gap].every(Number.isFinite)) throw Error('Missing opening finalists')
    const pair = Buffer.from([a, b, 0, 0, 0, 0, 0, 0, 0, 0])
    pair.writeFloatLE(q, 2)
    pair.writeFloatLE(gap, 6)
    return Buffer.concat([pair, checkpoint])
  } finally {
    tree?.free()
    game.free()
  }
}

if (isMainThread) {
  const file = process.argv[2] ?? 'engine/openings.bin'
  const old = readFileSync(file)
  const signature = searchSignature()
  const previous = old.toString('ascii', bookMagic.length, bookMagic.length + 64)
  // Reuse the coverage plan only. All values and candidates are recomputed.
  const pairs = new Map()
  const plan = Array.from(unpackBook(old, previous, pairs), ([key, data]) => [
    key,
    data[4],
    pairs.has(key),
  ])
  if (!plan.length) throw Error('Empty opening plan')
  const count = Math.min(plan.length, availableParallelism(), 8)
  console.log('Rebuilding %d positions on %d CPU workers', plan.length, count)
  const groups = Array.from({ length: count }, (_, index) => {
    const workerData = plan.filter((_, i) => i % count === index)
    return once(new Worker(new URL(import.meta.url), { workerData }), 'message')
  })
  const results = await Promise.all(groups)
  const chunks = [Buffer.from(bookMagic + signature)]
  let last = ''
  for (const [i, [key, , compare]] of plan.entries()) {
    const data = results[i % count][0][Math.floor(i / count)]
    let keep = 0
    while (keep < key.length && key[keep] === last[keep]) keep++
    const suffix = Buffer.from(key.slice(keep), 'latin1')
    const header = Buffer.from([keep | (compare ? 128 : 0), suffix.length, 0, 0])
    header.writeUInt16LE(data.length, 2)
    chunks.push(header, suffix, data)
    last = key
  }
  const book = Buffer.concat(chunks)
  if (book.length > 1_000_000) throw Error('Opening book exceeds 1 MB')
  if (signature !== searchSignature()) throw Error('Engine changed during rebuild')
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, book, { flag: 'wx' })
  renameSync(temp, file)
  console.log('Wrote %s (%d bytes)', file, book.length)
} else {
  initSync({ module: readFileSync('src/engine/generated/stone235_bg.wasm') })
  const net = new PolicyNet(readFileSync('engine/model.int8'))
  parentPort.postMessage(
    workerData.map(([key, depth, compare]) => compute(net, key, depth, compare)),
  )
  net.free()
}
