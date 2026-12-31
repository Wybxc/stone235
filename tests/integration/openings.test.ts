import { readFileSync } from 'node:fs'
import { beforeAll, expect, test, vi } from 'vitest'
import { Game, initSync, PolicyNet } from '../../src/engine/generated/stone235'
import { inverse, transform } from '../../src/engine/variation'
import { loadBook, openingKey, OpeningBook } from '../../src/engine/openings'

vi.mock('../../engine/openings.bin?url', () => ({
  default:
    'data:application/octet-stream;base64,' +
    readFileSync('engine/openings.bin').toString('base64'),
}))

beforeAll(loadBook)
initSync({ module: readFileSync('src/engine/generated/stone235_bg.wasm') })

test('a checkpoint restores completed work and leaves the final contest to the search', () => {
  const moves = new Uint8Array()
  const key = openingKey(moves, 3)!
  expect(openingKey(moves, 4)).not.toBe(key)
  expect(openingKey(moves)).toBeUndefined()
  expect(openingKey(new Uint8Array(20), 4)).toBeUndefined()
  const data = new OpeningBook().lookup(key)
  const game = new Game(moves)
  const net = new PolicyNet(readFileSync('engine/model.int8'))
  const search = game.halving(1024, 0, 1)!
  try {
    search.resume_opening(data)
    expect(search.recorded_rounds()).toBe(4)
    expect(search.point()).toBeUndefined()
    let y: Float32Array = new Float32Array()
    while (search.point() === undefined) {
      const x = search.step(y)
      if (!x.length) break
      y = net.infer(x)
    }
    expect(search.rejected()).toBe(false)
    const book = new OpeningBook()
    const alternate = book.plan(moves, 3, 0).alternative
    expect(alternate).toEqual([...search.finalists()])
    expect(alternate![0]).toBe(search.point())
    expect(game.preview(alternate![1], false)).toBe(1)
    expect(book.plan(moves, 3, 0).alternative).toEqual(alternate)
    expect(book.plan(moves, undefined, 0).alternative).toBeUndefined()
    expect(search.restored()).toBeGreaterThan(0)
    expect(search.expanded()).toBeGreaterThan(0)
    expect(search.restored() + search.expanded()).toBe(1024)
    expect(game.preview(search.point()!, false)).toBe(1)
  } finally {
    search.free()
    net.free()
    game.free()
  }
})

test('wrong history, different visit count and broken storage all fall back safely', () => {
  const bytes = new OpeningBook().lookup(openingKey(new Uint8Array(), 3)!)
  for (const [moves, budget, row] of [
    [[60], 1024, bytes],
    [[], 2048, bytes],
    [[], 1024, bytes.slice(0, -1)],
  ] as const) {
    const game = new Game([...moves])
    const tree = game.halving(budget, 0, 1)!
    tree.resume_opening(row)
    expect(tree.recorded_rounds()).toBe(0)
    tree.free()
    game.free()
  }

  vi.stubGlobal('localStorage', undefined)
  try {
    const book = new OpeningBook()
    const key = openingKey(Uint8Array.of(1, 2, 3, 4, 5, 6, 7), 3)!
    book.save(key, bytes)
    expect(book.lookup(key)).toEqual(bytes)
    expect(openingKey(Uint8Array.of(3, 2, 1, 4, 5, 6, 7), 3)).not.toBe(key)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('book symmetry preserves history order and does not affect a miss', () => {
  const book = new OpeningBook()
  for (let sym = 0; sym < 8; sym++) {
    const prefix = Uint8Array.of(60, transform(48, inverse(sym)))
    const plan = book.plan(prefix, 4, sym)
    expect([...plan.moves]).toEqual([60, 48])
    expect(plan.symmetry).toBe(sym)
    for (let p = 0; p < 121; p++) expect(transform(transform(p, sym), inverse(sym))).toBe(p)
  }
  const miss = Uint8Array.of(0, 1, 2, 3)
  expect(book.plan(miss, 3, 3)).toMatchObject({ moves: miss, symmetry: 0, alternative: undefined })
})
