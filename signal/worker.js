// Standalone Worker. Signalling only: no game packets, SDP logs or TURN secrets in storage.
const origins = new Set(['https://stone235.wybxc.cc', 'https://stone235.pages.dev'])
const HOUR = 3600000
const fail = (status = 403) => new Response(null, { status })
async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('')
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')
    const match = /^\/v1\/([a-f0-9]{32})\/(host|guest)$/.exec(url.pathname)
    if (
      !origins.has(origin) ||
      !match ||
      url.search ||
      request.headers.get('Upgrade') !== 'websocket'
    )
      return fail()
    const auth = /^stone235, *([a-f0-9]{64})$/.exec(
      request.headers.get('Sec-WebSocket-Protocol') || '',
    )
    if (!auth) return fail()
    const ip = request.headers.get('CF-Connecting-IP')
    if (!ip || !(await env.CONNECT.limit({ key: ip })).success) return fail(429)
    const [, id, role] = match
    // Only forward a verifier, never the reconnect token.
    const headers = new Headers({
      Upgrade: 'websocket',
      'Sec-WebSocket-Protocol': 'stone235',
      role,
      room: id,
      hostName: new URL(origin).hostname,
      seat: await digest(id + auth[1]),
      address: ip,
    })
    return env.ROOMS.getByName(id).fetch('https://internal/join', { headers })
  },
}

// Strict global issuance budget. No public route maps to this namespace.
export class Budget {
  constructor(ctx) {
    this.ctx = ctx
  }
  async fetch(request) {
    const { room, ips } = await request.json()
    const now = Date.now(),
      day = Math.floor(now / (24 * HOUR)),
      hour = Math.floor(now / HOUR)
    const keys = await Promise.all([...new Set(ips)].map((ip) => digest(day + ':' + ip)))
    const store = this.ctx.storage
    let b = await store.get('budget')
    if (!b || b.day !== day) b = { day, total: 0, rooms: {} }
    if (b.hour !== hour) Object.assign(b, { hour, count: 0, ips: {} })
    if (b.total >= 60 || b.count >= 15 || b.rooms[room] >= 12 || keys.some((k) => b.ips[k] >= 10))
      return fail(429)
    b.count++
    b.total++
    b.rooms[room] = (b.rooms[room] || 0) + 1
    for (const k of keys) b.ips[k] = (b.ips[k] || 0) + 1
    await store.put('budget', b)
    if (b.total === 1) await store.setAlarm((day + 1) * 24 * HOUR + 1000)
    return new Response(null, { status: 204 })
  }
  async alarm() {
    const b = await this.ctx.storage.get('budget')
    if (b && b.day < Math.floor(Date.now() / (24 * HOUR))) await this.ctx.storage.deleteAll()
  }
}
function send(ws, data) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(data))
}
const other = (role) => (role === 'host' ? 'guest' : 'host')
export class Room {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
  }
  socket(role) {
    return this.ctx.getWebSockets(role).find((w) => w.readyState === 1)
  }
  async fetch(request) {
    const h = request.headers,
      role = h.get('role'),
      seat = h.get('seat'),
      room = h.get('room')
    const store = this.ctx.storage
    let record = await store.get('seats')
    if (!record && role !== 'host') return fail(404)
    if (record?.closed) return fail(410)
    if (record && record[role] && record[role] !== seat) return fail()
    if (!record?.[role]) {
      const fresh = !record
      record = record || { expires: Date.now() + 12 * HOUR }
      record[role] = seat
      await store.put('seats', record)
      if (fresh) await store.setAlarm(record.expires)
    }
    if (record.expires <= Date.now()) return fail(410)
    const [client, ws] = Object.values(new WebSocketPair())
    this.socket(role)?.close(4001, 'replaced')
    this.ctx.acceptWebSocket(ws, [role])
    ws.serializeAttachment({
      role,
      room,
      ip: h.get('address'),
      host: h.get('hostName'),
      window: Date.now(),
      count: 0,
    })
    send(ws, { type: 'joined', expires: record.expires })
    const peer = this.socket(other(role))
    if (peer) this.pair(ws, peer)
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': 'stone235' },
    })
  }
  pair(ws, peer) {
    const epoch = crypto.randomUUID()
    for (const w of [ws, peer]) {
      const a = w.deserializeAttachment()
      w.serializeAttachment({
        ...a,
        epoch,
        start: Date.now(),
        sent: false,
        want: false,
        checking: false,
        issued: 0,
      })
      send(w, { type: 'pair', epoch })
    }
  }
  async webSocketMessage(ws, data) {
    let a = ws.deserializeAttachment()
    if (this.socket(a.role) !== ws) return
    const now = Date.now()
    if (now - a.window >= 60000) {
      a.window = now
      a.count = 0
    }
    if (++a.count > 24 || typeof data !== 'string' || data.length > 16384)
      return ws.close(4008, 'limit')
    ws.serializeAttachment(a)
    let m
    try {
      m = JSON.parse(data)
    } catch {
      return ws.close(4008, 'invalid')
    }
    const peer = this.socket(other(a.role))
    if (m?.type === 'leave') {
      // Explicit departure ends the invitation. A mere disconnect keeps both seats.
      const seats = await this.ctx.storage.get('seats')
      if (!seats || this.socket(a.role) !== ws) return
      await this.ctx.storage.put('seats', { ...seats, closed: true })
      for (const socket of this.ctx.getWebSockets()) socket.close(4003, 'closed')
      return
    }
    if (!peer || !a.epoch || m?.epoch !== a.epoch) return
    const b = peer.deserializeAttachment()
    if (b.epoch !== a.epoch) return
    if (m.type === 'restart') {
      if (now - a.start >= 3000) this.pair(ws, peer)
      return
    }
    if (
      m.type === 'sdp' &&
      !a.sent &&
      typeof m.sdp === 'string' &&
      m.sdp.startsWith('v=0') &&
      m.sdp.includes('m=application') &&
      !/m=(video|audio)/.test(m.sdp)
    ) {
      ws.serializeAttachment({ ...a, sent: true })
      send(peer, { type: 'sdp', epoch: a.epoch, sdp: m.sdp })
      return
    }
    if (!a.sent || !b.sent || now - a.start < 6000 || a.checking) return
    if (m.type === 'relay' && !a.want) {
      a.want = true
      ws.serializeAttachment(a)
      if (!b.want) return
      for (const w of [ws, peer]) {
        const state = w.deserializeAttachment()
        if (!(state.verified > now)) send(w, { type: 'verify', epoch: a.epoch })
      }
    } else if (
      m.type === 'token' &&
      a.want &&
      b.want &&
      typeof m.token === 'string' &&
      m.token.length <= 2048 &&
      !(a.verified > now)
    ) {
      ws.serializeAttachment({ ...a, checking: true })
      let ok = false
      try {
        const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: new URLSearchParams({ secret: this.env.VERIFY, response: m.token, remoteip: a.ip }),
        })
        const t = await res.json()
        ok = t.success && t.hostname === a.host && t.action === 'relay' && t.cdata === a.epoch
      } catch {}
      a = ws.deserializeAttachment()
      if (a.epoch !== m.epoch) return
      a.checking = false
      if (ok) a.verified = Date.now() + HOUR
      ws.serializeAttachment(a)
      if (!ok) {
        send(ws, { type: 'denied', epoch: a.epoch })
        return
      }
    } else return
    await this.issue(ws, peer, a.epoch)
  }
  async issue(ws, peer, epoch) {
    const pair = [ws, peer],
      states = pair.map((w) => w.deserializeAttachment())
    const current = () =>
      pair.every((w) => w.readyState === 1 && w.deserializeAttachment().epoch === epoch)
    if (
      !current() ||
      !states.every((a) => a.want && a.verified > Date.now() && Date.now() - a.issued > 420000)
    )
      return
    for (let i = 0; i < 2; i++)
      pair[i].serializeAttachment({ ...states[i], issued: Date.now(), want: false, sent: false })
    try {
      const quota = await this.env.BUDGET.getByName('global').fetch('https://internal/budget', {
        method: 'POST',
        body: JSON.stringify({ room: states[0].room, ips: states.map((s) => s.ip) }),
      })
      if (!quota.ok || !current()) throw Error()
      const { id, key } = JSON.parse(this.env.TURN)
      const configs = await Promise.all(
        states.map(async () => {
          const r = await fetch(
            'https://rtc.live.cloudflare.com/v1/turn/keys/' +
              id +
              '/credentials/generate-ice-servers',
            {
              method: 'POST',
              headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
              body: JSON.stringify({ ttl: 600, customIdentifier: 'stone235' }),
            },
          )
          if (!r.ok) throw Error()
          const { iceServers } = await r.json()
          return [iceServers]
            .flat()
            .filter((s) => s.credential)
            .map(({ username, credential, urls }) => ({
              username,
              credential,
              urls: [urls]
                .flat()
                .filter((u) => /^turns?:turn\.cloudflare\.com:/.test(u) && !u.includes(':53?')),
            }))
            .filter((s) => s.urls.length)
        }),
      )
      if (!configs.every((c) => c.length)) throw Error()
      if (current()) pair.forEach((w, i) => send(w, { type: 'ice', epoch, servers: configs[i] }))
    } catch {
      if (current()) pair.forEach((w) => send(w, { type: 'denied', epoch }))
    }
  }
  webSocketClose(ws) {
    const { role } = ws.deserializeAttachment()
    if (!this.socket(role)) send(this.socket(other(role)), { type: 'left' })
  }
  webSocketError(ws) {
    ws.close(1011, 'error')
  }
  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4002, 'expired')
    await this.ctx.storage.deleteAll()
  }
}
