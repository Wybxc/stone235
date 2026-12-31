import bookURL from '../../engine/openings.bin?url'
import { bytes } from './assets'
import { unpackBook } from './book-format'
import { openingDraw, transform, variedPoint } from './variation'
import { levels } from './levels'

declare const __OPENING_SIGNATURE__: string

const storageKey = 'stone235.rounds.v1'
const capacity = 192
const limit = 2048

// The first byte is log2(visits). The rest is the ordered move history,
// including captured stones. A board alone does not determine superko.
export function openingKey(moves: Uint8Array, difficulty?: number) {
  const level = difficulty && levels[difficulty - 1]
  if (level && level.visits >= 1024 && moves.length < 20)
    return String.fromCharCode(Math.log2(level.visits), ...moves)
}

let builtIn = new Map<string, Uint8Array>()
let finalists = new Map<string, number[]>()
export async function loadBook() {
  try {
    const pairs = new Map<string, number[]>()
    builtIn = unpackBook(await bytes(bookURL), __OPENING_SIGNATURE__, pairs)
    finalists = pairs
  } catch {
    // A slow or missing opening book must never delay a move.
  }
}

// Only bundled checkpoints enable variety. Local storage changes the cost,
// never which moves are eligible. A miss uses the original board orientation.
function openingPlan(moves: Uint8Array, difficulty?: number, seed?: number) {
  const key = openingKey(moves, difficulty)
  if (key && seed !== undefined) {
    const symmetry = seed & 7
    const oriented = moves.map((point) => transform(point, symmetry))
    const orientedKey = openingKey(oriented, difficulty)!
    const pair = finalists.get(orientedKey)
    if (pair) {
      const alternative =
        variedPoint(pair[0], pair, moves.length, difficulty === 4, openingDraw(seed, oriented)) ===
        pair[1]
          ? pair
          : undefined
      return { moves: oriented, key: orientedKey, symmetry, alternative }
    }
  }
  return { moves, key, symmetry: 0, alternative: undefined }
}

function loadLocal() {
  const rows = new Map<string, string>()
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (data?.signature === __OPENING_SIGNATURE__ && Array.isArray(data.entries)) {
      for (const item of data.entries.slice(-capacity)) {
        if (!Array.isArray(item) || item.length !== 2) continue
        const [key, row] = item
        if (
          typeof key === 'string' &&
          key.length <= 20 &&
          typeof row === 'string' &&
          row.length >= 5 &&
          row.length <= limit
        )
          rows.set(key, row)
      }
    }
  } catch {
    // File URLs and private browsing can restrict storage.
  }
  return rows
}

// Checkpoints contain intermediate statistics only. Even a full hit goes
// to the Worker and needs a fresh search of both remaining candidates.
export class OpeningBook {
  private local?: Map<string, string>
  private seed?: number
  private ready = false

  // Freeze availability on the first computer move, including when an
  // asynchronous download finishes between a move and an undo.
  plan(moves: Uint8Array, difficulty?: number, seed?: number) {
    if (difficulty && seed !== undefined && this.seed !== seed) {
      this.seed = seed
      this.ready = builtIn.size > 0
    }
    return openingPlan(moves, difficulty, this.ready ? seed : undefined)
  }

  lookup(key: string) {
    const base = builtIn.get(key)
    const local = (this.local ??= loadLocal()).get(key)
    if (local && local.charCodeAt(4) > (base?.[4] ?? 0))
      return Uint8Array.from(local, (ch) => ch.charCodeAt(0))
    return base ?? new Uint8Array()
  }

  save(key: string, data: Uint8Array) {
    if (data.length < 5 || data.length > limit || data[4] < 1 || data[4] > 4) return
    const cache = (this.local ??= loadLocal())
    cache.delete(key)
    cache.set(key, String.fromCharCode(...data))
    if (cache.size > capacity) cache.delete(cache.keys().next().value!)
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          signature: __OPENING_SIGNATURE__,
          entries: [...cache],
        }),
      )
    } catch {
      // Keep the completed rounds in this tab even if disk storage fails.
    }
  }
}
