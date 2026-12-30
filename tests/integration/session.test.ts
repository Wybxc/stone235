import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { initSync } from '../../src/engine/generated/stone235'
import { Session } from '../../src/game/session'

initSync({ module: readFileSync('src/engine/generated/stone235_bg.wasm') })

test('undo removes a human turn and reply from superko history', () => {
  const s = new Session()
  s.place(60)
  s.place(61)
  const version = s.version
  s.undo()
  expect(s.version).toBeGreaterThan(version)
  expect(s.last).toBe(0)
  expect(s.place(60)).toBe(true)
  expect(s.place(61)).toBe(true)
  s.start('bot', 'bot')
  s.place(60)
  s.place(61)
  s.undo()
  expect(s.paused).toBe(true)
  expect(s.last).toBe(1)
  expect(s.player).toBe(2)
})
