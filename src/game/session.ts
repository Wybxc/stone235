import { defaultLevel } from '../engine/levels'
import { Game } from '../engine/generated/stone235'
export type Side = 1 | 2
export type Controller = 'human' | 'bot'
export interface Frame {
  b: Uint8Array
  i: number
  p: Side
  taken: Uint8Array
  scores: Float64Array
  auto: boolean
  threats: Set<number>
}
export class Session {
  private game = new Game([])
  private history: Frame[] = [this.frame(-1, 2, new Uint8Array())]
  private controllers: Record<Side, Controller> = { 1: 'human', 2: 'bot' }
  difficulty: Record<Side, number> = { 1: defaultLevel, 2: defaultLevel }
  openingSeed = 0
  version = 0
  finishing = false
  paused = false
  get player() {
    return this.game.player() as Side
  }
  get over() {
    return this.game.over()
  }
  get pass() {
    return this.game.passed()
  }
  get last() {
    return this.history.length - 1
  }
  get current() {
    return this.history[this.last]
  }
  get same() {
    return this.controllers[1] === this.controllers[2]
  }
  get moves() {
    return Uint8Array.from(this.history.slice(1), (m) => m.i)
  }
  controller(side: Side) {
    return this.controllers[side]
  }
  bot(side = this.player) {
    return this.controller(side) === 'bot'
  }
  at(index: number) {
    return this.history[index]
  }
  private frame(i: number, p: Side, taken: Uint8Array): Frame {
    return {
      i,
      p,
      taken,
      b: this.game.cells(),
      scores: this.game.scores(),
      auto: i >= 0 && this.finishing,
      threats: new Set(this.game.threats()),
    }
  }
  start(black: Controller, white: Controller) {
    this.openingSeed = crypto.getRandomValues(new Uint32Array(1))[0]
    this.controllers = { 1: black, 2: white }
    this.restore(0)
    this.paused = false
  }
  private restore(n: number) {
    this.history.length = n + 1
    this.game.free()
    this.game = new Game(this.moves)
    this.finishing = false
    this.paused = this.bot() && !this.over
    this.version++
  }
  undo() {
    if (!this.last) return
    let n = this.last
    if (!this.same) while (n > 0 && !this.at(n).auto && this.bot(this.at(n).p)) n--
    this.restore(Math.max(0, n - 1))
  }
  preview(i: number, check: boolean) {
    return this.game.preview(i, check)
  }
  place(i: number) {
    const p = this.player
    const taken = this.game.place(i)
    if (!taken) return false
    this.history.push(this.frame(i, p, taken))
    this.version++
    if (this.over) this.finishing = false
    return true
  }
  finishStep() {
    const i = this.game.fast_move()
    return this.finishing && i !== undefined && this.place(i)
  }
  stopFinish() {
    this.finishing = false
    this.paused = this.bot() && !this.over
  }
}
