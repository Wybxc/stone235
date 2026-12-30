import { Session, type Side } from '../game/session'
import { Link, type Status } from './link'
import { save, operations, type Saved, type Action, type Operation } from './store'

export class Match {
  readonly link: Link
  status: Status | '已连接' | '棋谱不一致' | '保存失败' = '连接中'
  ready = false
  incoming?: Operation
  awaiting = false
  notice = ''
  prepared = false
  private revision = 0
  private deadline?: number
  private generation = 0
  readonly game = new Session()
  get host() {
    return this.data.role === 'host'
  }
  get started() {
    return this.data.started
  }
  get starting() {
    return !!this.data.starting || this.saving
  }
  prepare() {
    if (this.host || !this.ready || this.started || this.saving) return
    this.prepared = !this.prepared
    this.link.send({ type: 'prepare', prepared: this.prepared, revision: ++this.revision })
    this.update()
  }
  async begin() {
    if (!this.host || !this.ready || !this.prepared || this.started || this.starting) return
    const revision = this.revision
    this.data.starting = true
    this.update()
    if (!(await this.persist()) || !this.ready) return
    if (revision !== this.revision) return this.update()
    if (this.data.starting) {
      this.watch()
      this.link.send({ type: 'begin', revision })
    }
  }
  private clearVerification: () => void
  private synced = false
  private queue = Promise.resolve()
  private closed = false
  private saving = false
  private black: boolean
  private watchdog?: number
  constructor(
    readonly data: Saved,
    private update: () => void,
    verification: {
      verify: (epoch: string, send: (token: string) => void) => void
      clearVerification: () => void
    },
    private canFinish: () => Promise<boolean>,
    public pending = false,
  ) {
    const { verify, clearVerification } = verification
    this.clearVerification = clearVerification
    this.black = data.black
    // Rooms saved before the lobby protocol were already in play.
    data.started ??= true
    this.link = new Link(data, {
      status: (s) => {
        if (s === '等待对方' && this.pending) {
          this.pending = false
          void save(data)
            .then(() => save(undefined, 'pending'))
            .catch(() => this.stop('保存失败'))
        }
        this.generation++
        this.prepared = false
        this.revision = 0
        clearTimeout(this.deadline)
        if (this.incoming) this.notice = '连接中断，申请已失效'
        else if (data.requested) this.notice = '连接中断，申请待核实'
        this.status = s
        this.ready = false
        this.synced = false
        this.incoming = undefined
        this.awaiting = false
        clearTimeout(this.watchdog)
        if (s !== '中继验证') clearVerification()
        this.update()
      },
      open: () => {
        this.link.send({
          type: 'sync',
          lobby: 1,
          started: data.started,
          log: data.log,
          black: data.black,
        })
        this.watch()
      },
      message: (text) => {
        const generation = this.generation
        this.queue = this.queue
          .then(() => (generation === this.generation ? this.receive(JSON.parse(text)) : undefined))
          .catch(() => this.stop('棋谱不一致'))
      },
      verify,
    })
    if (!data.started && data.log.length) throw Error()
    if (data.started) this.game.start('human', 'human')
    for (const op of data.log) this.apply(op)
    this.link.setOver(this.game.over)
  }
  get side(): Side {
    return this.black ? 1 : 2
  }
  get busy() {
    return (
      !this.started ||
      !this.ready ||
      this.saving ||
      this.awaiting ||
      !!this.incoming ||
      !!this.data.requested
    )
  }
  get canMove() {
    return !this.busy && !this.game.over && this.game.player === this.side
  }
  private apply(action: Action) {
    const g = this.game
    if (action === 'again') {
      this.black = !this.black
      g.start('human', 'human')
    } else if (action === 'undo' && g.last) g.undo()
    else if (action === 'finish' && !g.over) {
      g.finishing = true
      while (!g.over) if (!g.finishStep()) throw Error()
    } else if (
      typeof action !== 'number' ||
      !Number.isInteger(action) ||
      action < 0 ||
      action >= 121 ||
      !g.place(action)
    )
      throw Error()
  }
  private watch(delay = 15000) {
    clearTimeout(this.watchdog)
    this.watchdog = window.setTimeout(() => {
      if (!this.closed) this.link.connect()
    }, delay)
  }
  private stop(reason: Status | '棋谱不一致' | '保存失败') {
    clearTimeout(this.deadline)
    this.ready = false
    this.status = reason
    clearTimeout(this.watchdog)
    this.link.close()
    if (!this.closed) this.update()
  }
  close() {
    clearTimeout(this.deadline)
    this.closed = true
    clearTimeout(this.watchdog)
    this.link.close()
    this.clearVerification()
  }
  private async persist() {
    this.saving = true
    try {
      await save(this.data)
    } catch {
      this.stop('保存失败')
      return false
    } finally {
      this.saving = false
    }
    return !this.closed
  }
  private async commit(op: Action, remote: boolean, sync = false) {
    if (remote) {
      if (typeof op === 'number') {
        if (this.game.player === this.side) throw Error()
      } else if (this.data.requested !== op) throw Error()
    }
    clearTimeout(this.watchdog)
    clearTimeout(this.deadline)
    this.notice =
      typeof op === 'number'
        ? ''
        : { undo: '已撤销上一手', finish: '已自动收官', again: '已交换先后手' }[op]
    this.apply(op)
    this.link.setOver(this.game.over)
    this.data.log.push(op)
    this.data.requested = this.incoming = undefined
    if (!(await this.persist())) return
    if (!sync && this.ready) {
      this.awaiting = !remote
      if (this.awaiting) this.watch()
      this.link.send({ type: remote ? 'ack' : 'action', op, n: this.data.log.length })
      this.link.activity()
      this.update()
    }
  }
  place(i: number) {
    if (this.canMove && this.game.preview(i, false)) void this.commit(i, false)
  }
  async request(op: Operation) {
    if (this.busy || (op === 'undo' && !this.game.last)) return
    if (op === 'finish' && (!(await this.canFinish()) || this.busy || this.closed)) return
    this.notice = ''
    this.data.requested = op
    if (!(await this.persist())) return
    if (!this.ready) return
    this.watch(40000)
    this.link.send({ type: 'request', op, n: this.data.log.length })
    this.update()
  }
  answer(yes: boolean, expired = false) {
    const op = this.incoming
    if (!op || !this.ready) return
    this.incoming = undefined
    if (yes) void this.commit(op, false)
    else {
      clearTimeout(this.deadline)
      this.notice = expired ? '申请已超时' : '已拒绝申请'
      this.link.send({ type: 'no', expired, n: this.data.log.length })
      this.update()
    }
  }
  private async receive(m: {
    type: string
    lobby: number
    started: boolean
    revision: number
    prepared: boolean
    expired: boolean
    unavailable: boolean
    n: number
    op: Action
    log: Action[]
    black: boolean
  }) {
    if (this.closed || !this.link.open) return
    const log = this.data.log
    if (m.type === 'sync') {
      if (m.lobby !== 1 || typeof m.started !== 'boolean')
        return this.stop('版本不一致，请双方刷新')
      if (
        this.synced ||
        !Array.isArray(m.log) ||
        m.black !== !this.data.black ||
        Math.abs(m.log.length - log.length) > 1
      )
        throw Error()
      // Only the guest commits a start first. The host may have lost its acknowledgement.
      if (m.started !== this.started) {
        if (this.host && this.data.starting && m.started) {
          this.data.started = true
          this.game.start('human', 'human')
        } else if (this.host || !this.started) throw Error()
      }
      if (this.data.starting) {
        this.data.starting = false
        if (!(await this.persist())) return
      }
      if (!this.started && m.log.length) throw Error()
      for (let i = 0; i < Math.min(m.log.length, log.length); i++)
        if (m.log[i] !== log[i]) throw Error()
      // A sender must wait for acknowledgement before making another change.
      if (m.log.length > log.length) await this.commit(m.log[log.length], true, true)
      if (this.data.requested) {
        this.data.requested = undefined
        this.notice = '申请已失效'
        if (!(await this.persist())) return
      }
      this.synced = true
      this.link.send({ type: 'ready', n: log.length })
      return
    }
    if (m.type === 'ready' && this.synced && m.n === log.length && !this.ready) {
      clearTimeout(this.watchdog)
      this.ready = true
      this.status = '已连接'
      this.update()
      return
    }
    if (!this.ready) return
    if (!this.started) {
      if (
        m.type === 'prepare' &&
        this.host &&
        m.revision === this.revision + 1 &&
        typeof m.prepared === 'boolean'
      ) {
        this.prepared = m.prepared
        this.revision = m.revision
        this.data.starting = false
        clearTimeout(this.watchdog)
        this.update()
      } else if (
        m.type === 'begin' &&
        !this.host &&
        this.prepared &&
        m.revision === this.revision
      ) {
        this.data.started = true
        this.game.start('human', 'human')
        this.awaiting = true
        if (!(await this.persist()) || !this.ready) return
        this.watch()
        this.link.send({ type: 'started' })
        this.update()
      } else if (m.type === 'started' && this.host && this.data.starting) {
        clearTimeout(this.watchdog)
        this.data.started = true
        this.data.starting = false
        this.game.start('human', 'human')
        if (!(await this.persist()) || !this.ready) return
        this.link.send({ type: 'ack', n: 0 })
        this.update()
      }
      return
    }
    if (m.type === 'ack' && this.awaiting && m.n === log.length) {
      this.awaiting = false
      clearTimeout(this.watchdog)
      this.update()
    } else if (m.type === 'action' && m.n === log.length + 1) {
      await this.commit(m.op, true)
    } else if (m.type === 'request') {
      const generation = this.generation
      let verified = true
      if (m.op === 'finish' && !this.busy && m.n === log.length && !this.game.over) {
        // The peer's worker can finish earlier. Bound the wait to keep recovery responsive.
        let timer: number | undefined
        verified = await Promise.race([
          this.canFinish(),
          new Promise<boolean>((resolve) => {
            timer = window.setTimeout(() => resolve(false), 5000)
          }),
        ])
        clearTimeout(timer)
        if (this.closed || generation !== this.generation || !this.ready) return
      }
      if (
        this.busy ||
        m.n !== log.length ||
        typeof m.op === 'number' ||
        !operations.includes(m.op) ||
        (m.op === 'undo' && !this.game.last) ||
        (m.op === 'finish' && (this.game.over || !verified))
      ) {
        this.link.send({ type: 'no', n: m.n, unavailable: true })
        return
      }
      this.notice = ''
      this.deadline = window.setTimeout(() => this.answer(false, true), 30000)
      this.incoming = m.op
      this.update()
    } else if (m.type === 'no' && m.n === log.length && this.data.requested) {
      clearTimeout(this.watchdog)
      this.notice = m.unavailable
        ? '对方暂时无法接受申请'
        : m.expired
          ? '申请已超时'
          : '对方未同意' +
            { undo: '悔棋', finish: '自动收官', again: '再开一局' }[this.data.requested]
      this.data.requested = undefined
      await this.persist()
      this.update()
    }
  }
}
