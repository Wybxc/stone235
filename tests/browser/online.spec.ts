import { expect, test, type WebSocketRoute } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'

test.use({ offline: false })
test('two peers prepare, play, review a live change, reconnect and swap seats', async ({
  browser,
}) => {
  // Only signalling is local. Chromium still negotiates an ordered RTCDataChannel.
  const origin = 'https://stone235.wybxc.cc/'
  const sockets = new Map<string, WebSocketRoute>()
  async function open(url: string) {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const resources = new Set(readdirSync('dist/assets').map((file) => '/assets/' + file))
    await p.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== new URL(origin).origin) return route.abort()
      if (resources.has(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname })
      return route.fulfill({ path: 'dist/index.html', contentType: 'text/html' })
    })
    await p.addInitScript(() => {
      window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor() {
          super({ iceServers: [] })
        }
      }
    })
    await p.routeWebSocket(/^wss:\/\//, (ws) => {
      if (ws.url().includes('0'.repeat(32))) {
        void ws.close({ code: 4002 })
        return
      }
      const role = ws.url().split('/').pop()!
      const peer = () => sockets.get(role === 'host' ? 'guest' : 'host')
      sockets.set(role, ws)
      ws.send(JSON.stringify({ type: 'joined' }))
      if (peer()) {
        const pair = JSON.stringify({ type: 'pair', epoch: crypto.randomUUID() })
        ws.send(pair)
        peer()!.send(pair)
      }
      ws.onMessage((data) => {
        if (JSON.parse(String(data)).type === 'sdp') peer()?.send(data)
      })
      ws.onClose(() => {
        if (sockets.get(role) !== ws) return
        sockets.delete(role)
        peer()?.send(JSON.stringify({ type: 'left' }))
      })
    })
    await p.goto(url)
    return p
  }
  const a = await open(origin)
  await a.click('#local')
  await a.check('input[name=white][value=human]')
  await a.click('#settings button')
  await a.click('#board')
  await a.click('#homeButton')
  await a.click('#onlineButton')
  await a.click('#create')
  await expect(a.locator('#begin')).toBeDisabled()
  await a.click('#away')
  await expect(a.locator('#create')).toBeVisible()
  await a.click('#dismiss')
  await a.click('#continueLocal')
  await expect(a.locator('#count')).toHaveText('第 2 手')
  await a.click('#homeButton')
  await a.click('#onlineButton')
  await a.click('#continueRoom')
  const b = await open(await a.inputValue('#link'))
  await expect(b.locator('#readyButton')).toBeVisible()
  await expect(b.locator('#roomState')).toHaveText('请确认准备')
  await expect(b.locator('#readyButton')).toBeEnabled()
  await expect(b.locator('#create')).toBeHidden()
  await expect(b.locator('#join')).toBeHidden()
  await b.goBack()
  await expect(b.locator('#create')).toBeVisible()
  await b.click('#dismiss')
  await expect(b.locator('#onlineButton')).toBeVisible()
  await b.goto(origin + '#room=' + '0'.repeat(32) + '.1')
  await expect(b.locator('#roomState')).toHaveText(/房间不可用|连接失败/)
  await expect(b.locator('#create')).toBeHidden()
  await b.click('#away')
  await expect(b.locator('#create')).toBeVisible()
  await expect(b.locator('#continueRoom')).toBeVisible()
  await b.click('#continueRoom')
  await b.click('#readyButton')
  await expect(a.locator('#begin')).toBeEnabled()
  await b.click('#readyButton')
  await expect(a.locator('#begin')).toBeDisabled()
  await b.click('#readyButton')
  await a.click('#begin')
  for (const p of [a, b]) {
    await expect(p.locator('#board')).toBeVisible()
    await expect(p.locator('#hint')).toBeHidden()
    await expect(p.locator('#hint')).toBeDisabled()
  }
  await expect(a.locator('#turn')).toHaveText('轮到你')
  await a.click('#board')
  await expect(b.locator('#turn')).toHaveText('轮到你')
  await b.locator('#board').click({ position: { x: 142, y: 142 } })
  await expect(a.locator('#turn')).toHaveText('轮到你')
  // Hold each outbound request until both sides have entered the waiting state.
  for (const p of [a, b]) {
    await p.evaluate(() => {
      const send = RTCDataChannel.prototype.send
      const queue: Array<() => void> = []
      RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: string) {
        queue.push(() => Reflect.apply(send, this, [data]))
      } as typeof send
      window.addEventListener(
        'releaseRequest',
        () => {
          RTCDataChannel.prototype.send = send
          for (const flush of queue) flush()
        },
        { once: true },
      )
    })
    await p.click('#undo')
    await expect(p.locator('#question')).toContainText('等待对方同意')
  }
  for (const p of [a, b]) await p.evaluate(() => window.dispatchEvent(new Event('releaseRequest')))
  for (const p of [a, b]) await expect(p.locator('#undo')).toBeEnabled()
  await a.click('#undo')
  await b.click('#reject')
  await expect(a.locator('#question')).toContainText('未同意')
  await a.click('#undo')
  await a.click('#review')
  await expect(a.locator('#analysis')).toBeHidden()
  await b.click('#accept')
  await expect(a.locator('#question')).toHaveText('已撤销上一手')
  await a.click('#first')
  await a.click('#last')
  await expect(a.locator('#count')).toHaveText('2 / 2 手')
  await a.click('#returnGame')
  await expect(a.locator('#count')).toHaveText('第 2 手')
  await b.reload()
  await expect(b.locator('#turn')).toHaveText('轮到你', { timeout: 15000 })
  // Restore a known proven position on both ends to exercise finish during replay.
  const moves: number[] = JSON.parse(readFileSync('tests/fixtures/endgame.json', 'utf8'))
  for (const p of [a, b]) {
    await p.click('#roomButton')
    await p.click('#away')
    await p.evaluate(
      (log) =>
        new Promise<void>((resolve, reject) => {
          const db = indexedDB.open('stone235')
          db.onsuccess = () => {
            const tx = db.result.transaction('games', 'readwrite')
            const store = tx.objectStore('games')
            const req = store.get('current')
            req.onsuccess = () => store.put({ ...req.result, log }, 'current')
            tx.oncomplete = () => resolve()
            tx.onabort = () => reject(tx.error)
          }
        }),
      moves,
    )
    await p.click('#continueRoom')
  }
  await expect(b.locator('#finish')).toBeVisible({ timeout: 15000 })
  await b.click('#review')
  await a.click('#finish')
  await b.click('#accept')
  await b.click('#returnGame')
  await b.click('#review')
  await expect(b.locator('#forecastLabel')).toHaveText('终局')
  await b.click('#returnGame')
  await a.click('#rematch')
  await b.click('#accept')
  await expect(b.locator('#turn')).toHaveText('轮到你')
  await expect(a.locator('#count')).toHaveText('第 1 手')
  await a.close()
  await b.close()
})
