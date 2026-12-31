import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { Task } from '../../src/engine/client'
import type { Request } from '../../src/engine/protocol'

vi.mock('../../src/engine/assets', () => ({ loadWeights: async () => new Uint8Array() }))

const replies: Array<() => void> = []
vi.mock('../../src/engine/worker?worker', () => ({
  default: class {
    onmessage?: (e: { data: Request & { value: number } }) => void
    terminate() {}
    postMessage(request: Request) {
      replies.push(() => this.onmessage?.({ data: { ...request, value: 60 } }))
    }
  },
}))

test('a late reply cannot place a stone after cancellation or a history change', async () => {
  let version = 1
  const task = new Task(
    new WebAssembly.Module(readFileSync('src/engine/generated/stone235_bg.wasm')),
    () => version,
  )
  const place = vi.fn()
  const run = () => task.run('search', new Uint8Array(), place)
  run()
  await Promise.resolve()
  task.cancel()
  run()
  await Promise.resolve()
  replies[0]()
  version++
  replies[1]()
  expect(place).not.toHaveBeenCalled()
  run()
  await Promise.resolve()
  replies[2]()
  expect(place).toHaveBeenCalledExactlyOnceWith(60)
})
