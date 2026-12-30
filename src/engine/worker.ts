import { Game, initSync } from './generated/stone235'
import type { Request, Reply } from './protocol'
self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { module, moves, id, version, type } = data
  initSync({ module })
  const game = new Game(moves)
  const value = type === 'prove' ? game.winner() : game.search()
  game.free()
  if (value === undefined) throw Error('No legal move')
  self.postMessage({ id, version, type, value } satisfies Reply)
}
