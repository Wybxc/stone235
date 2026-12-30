export class Replay {
  private timer?: number
  index: number
  constructor(
    readonly last: number,
    readonly hints: boolean,
    readonly mark: number,
  ) {
    this.index = last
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
