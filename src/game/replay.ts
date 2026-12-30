import type { Session, Side } from './session'
export class Replay {
  private timer?: number
  index: number
  readonly frames: ReturnType<Session['at']>[]
  readonly last: number
  constructor(
    session: Session,
    readonly hints: boolean,
    readonly mark: number,
    readonly side?: Side,
  ) {
    this.index = this.last = session.last
    this.frames = Array.from({ length: this.last + 1 }, (_, i) => session.at(i))
  }
  get playing() {
    return this.timer !== undefined
  }
  seek(i: number, playing = false) {
    this.index = Math.max(0, Math.min(this.last, i))
    if (!playing || this.index === this.last) this.stop()
  }
  stop() {
    window.clearInterval(this.timer)
    this.timer = undefined
  }
  toggle(render: () => void) {
    if (this.playing) this.stop()
    else {
      if (this.index === this.last) this.index = 0
      this.timer = window.setInterval(() => {
        this.seek(this.index + 1, true)
        render()
      }, 850)
    }
    render()
  }
}
