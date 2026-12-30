import { Session, type Side } from '../game/session'
import { Link, type Status } from './link'
import { save, operations, type Saved, type Action, type Operation } from './store'
import { verify, clearVerification } from './verify'

export class Match {
  readonly link: Link
  status: Status | '已连接' | '棋谱不一致' | '保存失败' = '连接中'
  ready = false
  incoming?: Operation
  private awaiting = false
  private synced = false
  private queue = Promise.resolve()
  private closed = false
  private saving = false
  private black: boolean
  private watchdog?: number
  constructor(
    private game: Session,
    readonly data: Saved,
    private update: () => void,
    private reviewing: () => boolean,
    private canFinish: () => boolean,
  ) {
    this.black = data.black
    this.link = new Link(data, {
      status: (s) => {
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
        this.link.send({ type: 'sync', log: data.log, black: data.black })
        this.watch()
      },
      message: (text) => {
        this.queue = this.queue
          .then(() => this.receive(JSON.parse(text)))
          .catch(() => this.stop('棋谱不一致'))
      },
      verify,
    })
    game.start('human', 'human')
    for (const op of data.log) this.apply(op)
    this.link.setOver(game.over)
  }
  get side(): Side {
    return this.black ? 1 : 2
  }
  get busy() {
    return !this.ready || this.saving || this.awaiting || !!this.incoming || !!this.data.requested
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
  private watch() {
    clearTimeout(this.watchdog)
    this.watchdog = window.setTimeout(() => {
      if (!this.closed) this.link.connect()
    }, 15000)
  }
  private stop(reason: Status | '棋谱不一致' | '保存失败') {
    this.ready = false
    this.status = reason
    clearTimeout(this.watchdog)
    this.link.close()
    if (!this.closed) this.update()
  }
  close() {
    this.closed = true
    clearTimeout(this.watchdog)
    this.link.close()
    clearVerification()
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
    this.apply(op)
    this.link.setOver(this.game.over)
    this.data.log.push(op)
    this.data.requested = this.incoming = undefined
    if (!(await this.persist())) return
    if (!sync) {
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
    if (this.busy || (op === 'finish' && !this.canFinish())) return
    this.data.requested = op
    if (!(await this.persist())) return
    this.link.send({ type: 'request', op, n: this.data.log.length })
    this.update()
  }
  answer(yes: boolean) {
    const op = this.incoming
    if (!op) return
    this.incoming = undefined
    if (yes) void this.commit(op, false)
    else {
      this.link.send({ type: 'no', n: this.data.log.length })
      this.update()
    }
  }
  private async receive(m: { type: string; n: number; op: Action; log: Action[]; black: boolean }) {
    if (this.closed || !this.link.open) return
    const log = this.data.log
    if (m.type === 'sync') {
      if (
        this.synced ||
        !Array.isArray(m.log) ||
        m.black !== !this.data.black ||
        Math.abs(m.log.length - log.length) > 1
      )
        throw Error()
      for (let i = 0; i < Math.min(m.log.length, log.length); i++)
        if (m.log[i] !== log[i]) throw Error()
      // A sender must wait for acknowledgement before making another change.
      if (m.log.length > log.length) await this.commit(m.log[log.length], true, true)
      if (this.data.requested) {
        this.data.requested = undefined
        await this.persist()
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
    if (m.type === 'ack' && m.n === log.length) {
      this.awaiting = false
      clearTimeout(this.watchdog)
      this.update()
    } else if (m.type === 'action' && m.n === log.length + 1) {
      await this.commit(m.op, true)
    } else if (m.type === 'request') {
      if (
        this.busy ||
        this.reviewing() ||
        m.n !== log.length ||
        typeof m.op === 'number' ||
        !operations.includes(m.op) ||
        (m.op === 'undo' && !this.game.last) ||
        (m.op === 'finish' && (this.game.over || !this.canFinish()))
      ) {
        this.link.send({ type: 'no', n: m.n })
        return
      }
      this.incoming = m.op
      this.update()
    } else if (m.type === 'no' && m.n === log.length && this.data.requested) {
      this.data.requested = undefined
      await this.persist()
      this.update()
    }
  }
}
