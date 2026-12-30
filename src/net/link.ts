export type Seat = { room: string; role: 'host' | 'guest'; token: string; expires?: number }
export type Status =
  | '版本不一致，请双方刷新'
  | '房间已解散'
  | '连接中'
  | '等待对方'
  | '直连中'
  | '中继验证'
  | '中继中'
  | '同步中'
  | '已断开'
  | '房间不可用'
  | '连接失败'
  | '中继不可用'
  | '已在别处连接'
type Callbacks = {
  status: (s: Status) => void
  open: () => void
  message: (text: string) => void
  verify: (epoch: string, send: (token: string) => void) => void
}
const endpoint = 'wss://stone235-link.wybxc.workers.dev/v1/'
export class Link {
  private ws?: WebSocket
  private pc?: RTCPeerConnection
  private channel?: RTCDataChannel
  private epoch = ''
  private reconnect?: number
  private timeout?: number
  private lost?: number
  private retries = 0
  private attempts = 0
  private relay = false
  private completed = false
  private lastActivity = Date.now()
  private joined = false
  private idle = false
  get paired() {
    return !!this.epoch
  }
  leave() {
    if (this.ws?.readyState === WebSocket.OPEN) this.signal('leave')
  }
  get relayed() {
    return this.relay
  }
  activity() {
    this.lastActivity = Date.now()
    if (!this.completed && this.idle && this.relay && this.open) {
      this.idle = false
      this.requestRelay()
    }
  }
  constructor(
    private seat: Seat,
    private cb: Callbacks,
  ) {}
  get open() {
    return this.channel?.readyState === 'open'
  }
  private reset() {
    window.clearTimeout(this.timeout)
    window.clearTimeout(this.lost)
    const pc = this.pc
    this.pc = undefined
    this.channel = undefined
    pc?.close()
  }
  close() {
    this.reset()
    this.epoch = ''
    window.clearTimeout(this.reconnect)
    const socket = this.ws
    this.ws = undefined
    socket?.close()
  }
  retryNow() {
    this.attempts = this.retries = 0
    this.connect()
  }
  connect() {
    this.close()
    this.cb.status('连接中')
    const { room, role, token } = this.seat
    const ws = (this.ws = new WebSocket(endpoint + room + '/' + role, ['stone235', token]))
    ws.onmessage = (e) => {
      if (this.ws !== ws) return
      const m = JSON.parse(e.data)
      if (m.type === 'joined') {
        this.joined = true
        if (Number.isFinite(m.expires)) this.seat.expires = m.expires
        this.cb.status('等待对方')
        return
      }
      if (m.type === 'left') {
        this.epoch = ''
        this.reset()
        this.cb.status('等待对方')
        return
      }
      if (m.type === 'pair') {
        this.epoch = m.epoch
        if (++this.attempts > 5) {
          this.fail('连接失败')
          return
        }
        void this.negotiate()
        return
      }
      if (m.epoch !== this.epoch) return
      switch (m.type) {
        case 'sdp':
          void this.receiveDescription(m.sdp)
          break
        case 'verify':
          this.cb.status('中继验证')
          this.cb.verify(this.epoch, (token) => {
            if (this.epoch === m.epoch) this.signal('token', { token })
          })
          break
        case 'ice':
          void this.negotiate(m.servers)
          break
        case 'denied':
          this.fail('中继不可用')
          break
      }
    }
    ws.onclose = (e) => {
      if (this.ws !== ws) return
      if (e.code === 4003) return this.fail('房间已解散')
      if (e.code === 4001) return this.fail('已在别处连接')
      if (e.code === 4002 || e.code === 4008) return this.fail('房间不可用')
      // A healthy data channel can keep playing through a signalling outage.
      if (!this.open) this.retry()
    }
  }
  private retry() {
    this.close()
    if (++this.retries > (this.joined ? 5 : 1)) return this.fail('连接失败')
    this.cb.status('已断开')
    this.reconnect = window.setTimeout(
      () => this.connect(),
      Math.min(30000, 1000 * 2 ** this.retries),
    )
  }
  cancelVerify() {
    this.fail('中继不可用')
  }
  private fail(status: Status) {
    this.close()
    this.cb.status(status)
  }
  private signal(type: string, body: object = {}) {
    if (this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ type, epoch: this.epoch, ...body }))
    else this.retry()
  }
  send(data: object) {
    if (!this.open) return false
    try {
      this.channel!.send(JSON.stringify(data))
      return true
    } catch {
      this.retry()
      return false
    }
  }
  private async negotiate(servers?: RTCIceServer[]) {
    this.reset()
    this.relay = !!servers
    this.cb.status(servers ? '中继中' : '直连中')
    this.idle = false
    const pc = (this.pc = new RTCPeerConnection({
      iceServers: servers ?? [{ urls: 'stun:stun.cloudflare.com:3478' }],
      iceTransportPolicy: servers ? 'relay' : 'all',
    }))
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return
      if (pc.connectionState === 'connected') window.clearTimeout(this.lost)
      if (this.open && ['disconnected', 'failed'].includes(pc.connectionState)) {
        window.clearTimeout(this.lost)
        this.lost = window.setTimeout(() => this.restart(pc), 5000)
      }
    }
    this.timeout = window.setTimeout(
      () => {
        if (pc !== this.pc || this.open) return
        if (servers) this.fail('中继不可用')
        else this.requestRelay()
      },
      servers ? 20000 : 10500,
    )
    if (this.seat.role === 'host') {
      this.bind(pc, pc.createDataChannel('stone235', { ordered: true }))
      await this.describe(pc)
    } else pc.ondatachannel = (e) => this.bind(pc, e.channel)
  }
  private requestRelay() {
    this.signal('relay')
    this.timeout = window.setTimeout(() => {
      if (!this.open) this.fail('中继不可用')
    }, 120000)
  }
  private restart(pc: RTCPeerConnection) {
    if (this.pc === pc && this.idle) {
      this.fail('已断开')
      return
    }
    if (this.pc !== pc) return
    this.reset()
    this.cb.status('连接中')
    this.signal('restart')
    if (this.ws?.readyState === WebSocket.OPEN)
      this.timeout = window.setTimeout(() => this.retry(), 6500)
  }
  private async describe(pc: RTCPeerConnection) {
    try {
      await pc.setLocalDescription()
      // Batch candidates so trickle ICE cannot generate a request per candidate.
      if (pc.iceGatheringState !== 'complete')
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 3500)
          pc.onicegatheringstatechange = () => {
            if (pc.iceGatheringState === 'complete') {
              window.clearTimeout(timer)
              resolve()
            }
          }
        })
      if (this.pc === pc) this.signal('sdp', { sdp: pc.localDescription!.sdp })
    } catch {
      if (this.pc === pc) this.fail('连接失败')
    }
  }
  private async receiveDescription(sdp: string) {
    const pc = this.pc
    if (!pc) return
    try {
      const answer = this.seat.role === 'host'
      await pc.setRemoteDescription({ type: answer ? 'answer' : 'offer', sdp })
      if (!answer && this.pc === pc) await this.describe(pc)
    } catch {
      if (this.pc === pc) this.fail('连接失败')
    }
  }
  private bind(pc: RTCPeerConnection, ch: RTCDataChannel) {
    if (pc !== this.pc || this.channel || ch.label !== 'stone235') {
      ch.close()
      return
    }
    this.channel = ch
    ch.onopen = () => {
      if (pc !== this.pc) return
      window.clearTimeout(this.timeout)
      this.attempts = this.retries = 0
      this.cb.status('同步中')
      this.cb.open()
      if (this.relay) this.scheduleRenewal()
    }
    ch.onmessage = (e) => {
      if (pc !== this.pc) return
      if (typeof e.data !== 'string' || e.data.length > 32768) return this.fail('连接失败')
      this.cb.message(e.data)
    }
    ch.onclose = () => {
      if (pc === this.pc) this.restart(pc)
    }
  }
  private scheduleRenewal() {
    this.timeout = window.setTimeout(() => {
      // Never renew a relay just because two abandoned tabs are still open.
      this.idle = this.completed || Date.now() - this.lastActivity > 470000
      if (!this.idle && this.open) this.requestRelay()
    }, 480000)
  }
  setOver(over: boolean) {
    this.completed = over
  }
}
