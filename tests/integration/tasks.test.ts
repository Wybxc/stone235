import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { Task } from '../../src/engine/client'
import type { Request } from '../../src/engine/protocol'

const replies: Array<() => void> = []
vi.mock('../../src/engine/worker?worker&inline', () => ({
  default: class {
    onmessage?: (e: { data: Request & { value: number } }) => void
    terminate() {}
    postMessage(request: Request) {
      replies.push(() => this.onmessage?.({ data: { ...request, value: 60 } }))
    }
  },
}))

test('a late reply cannot place a stone after cancellation or a history change', () => {
  let version = 1
  const task = new Task(
    new WebAssembly.Module(readFileSync('src/engine/generated/stone235_bg.wasm')),
    () => version,
  )
  const place = vi.fn()
  const run = () => task.run('search', new Uint8Array(), place)
  run()
  task.cancel()
  run()
  replies[0]()
  version++
  replies[1]()
  expect(place).not.toHaveBeenCalled()
  run()
  replies[2]()
  expect(place).toHaveBeenCalledExactlyOnceWith(60)
})
