import { test, expect, vi } from 'vitest'
import { Budget, Room } from './worker.js'

test('no credential request without two verified, consenting peers and an available budget', async () => {
  const quota = vi.fn(async () => new Response(null, { status: 429 }))
  const room = new Room({}, { BUDGET: { getByName: () => ({ fetch: quota }) } })
  function socket() {
    let a = { epoch: 'pair', issued: 0, want: true, verified: Date.now() + 60000 }
    return {
      readyState: 1,
      deserializeAttachment: () => a,
      serializeAttachment: (x) => {
        a = x
      },
      send: vi.fn(),
    }
  }
  const a = socket(),
    b = socket()
  b.deserializeAttachment().verified = 0
  await room.issue(a, b, 'pair')
  b.deserializeAttachment().verified = Date.now() + 60000
  b.deserializeAttachment().want = false
  await room.issue(a, b, 'pair')
  expect(quota).not.toHaveBeenCalled()
  b.deserializeAttachment().want = true
  await room.issue(a, b, 'pair')
  expect(quota).toHaveBeenCalledTimes(1)
  expect(a.send).toHaveBeenCalledWith(JSON.stringify({ type: 'denied', epoch: 'pair' }))
})

test('hourly address and global limits survive object re-creation and room rotation', async () => {
  let saved
  const storage = {
    get: async () => structuredClone(saved),
    put: async (_, v) => {
      saved = structuredClone(v)
    },
    setAlarm: async () => {},
  }
  const spend = async (i, ip) =>
    new Budget({ storage }).fetch({ json: async () => ({ room: String(i), ips: [ip, ip] }) })
  for (let i = 0; i < 10; i++) expect((await spend(i, 'a')).status).toBe(204)
  expect((await spend(10, 'a')).status).toBe(429)
  for (let i = 10; i < 15; i++) expect((await spend(i, 'b')).status).toBe(204)
  expect((await spend(15, 'c')).status).toBe(429)
})
