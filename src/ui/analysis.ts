import { WorkerClass } from '../engine/client'
import { loadReviewHeads, loadWeights } from '../engine/assets'
import type { Estimate, ReviewRequest } from '../engine/protocol'
import type { Replay } from '../game/replay'
import { button, element } from './dialogs'

const inset = 24

export function analysis(module: WebAssembly.Module, seek: (n: number) => void, draw: () => void) {
  const panel = element('analysis'),
    toggle = button('ownership')
  const label = element('forecastLabel'),
    value = element('margin')
  const chart = element<HTMLCanvasElement>('trend')
  let worker: Worker | undefined, active: Replay | undefined, rows: Estimate[] | undefined
  let cached: { key: Replay['frames'][number]; rows: Estimate[] } | undefined
  let show = true

  function close() {
    active = rows = undefined
    worker?.terminate()
    worker = undefined
    panel.hidden = true
  }

  function fail() {
    worker?.terminate()
    worker = undefined
    label.textContent = '分析不可用'
  }

  async function open(replay: Replay) {
    close()
    active = replay
    panel.hidden = false
    toggle.disabled = true
    label.textContent = '分析中…'
    value.textContent = ''
    chart.getContext('2d')!.clearRect(0, 0, chart.width, chart.height)
    const key = replay.frames[replay.last]
    const update = (result: Estimate[]) => {
      if (active !== replay) return
      if (result.length !== replay.last + 1) return fail()
      rows = result
      cached = { key, rows: result }
      worker?.terminate()
      worker = undefined
      toggle.disabled = false
      render()
      draw()
    }
    if (cached?.key === key) return update(cached.rows)
    const [weights, heads] = await Promise.all([loadWeights(), loadReviewHeads()])
    if (active !== replay) return
    if (!weights || !heads) return fail()
    try {
      worker = new WorkerClass()
      worker.onmessage = ({ data }: MessageEvent<Estimate[]>) => update(data)
      worker.onerror = worker.onmessageerror = () => {
        if (active === replay) fail()
      }
      const moves = Uint8Array.from(replay.frames.slice(1), (f) => f.i)
      worker.postMessage({ type: 'review', moves, module, weights, heads } satisfies ReviewRequest)
    } catch {
      fail()
    }
  }

  function render() {
    if (!active || !rows) return
    const { margin, final } = rows[active.index]
    label.textContent = final ? '终局' : '预计分差'
    const amount = Math.abs(margin).toFixed(final ? 0 : 1)
    value.textContent = Number(amount)
      ? (margin > 0 ? '黑 +' : '白 +') + amount
      : final
        ? '平局白胜'
        : '持平'
    trend(chart, rows, active.index)
  }
  toggle.onclick = () => {
    show = !show
    toggle.setAttribute('aria-checked', String(show))
    draw()
  }
  function select(e: PointerEvent) {
    if (!active || !rows) return
    const box = chart.getBoundingClientRect()
    seek(Math.round(((e.clientX - box.left - inset) * active.last) / (box.width - inset - 6)))
  }
  chart.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    chart.setPointerCapture(e.pointerId)
    select(e)
  }
  chart.onpointermove = (e) => {
    if (chart.hasPointerCapture(e.pointerId)) select(e)
  }
  return {
    open,
    close,
    render,
    ownership: () => (active && show ? rows?.[active.index].ownership : undefined),
  }
}

function trend(canvas: HTMLCanvasElement, rows: Estimate[], current: number) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = window.devicePixelRatio || 1
  if (!w || !h) return
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  const c = canvas.getContext('2d')!
  c.scale(dpr, dpr)
  const mid = h / 2,
    last = rows.length - 1
  const bound = Math.max(2, Math.ceil(Math.max(...rows.map((r) => Math.abs(r.margin)))))
  const x = (i: number) => inset + ((w - inset - 6) * i) / Math.max(1, last)
  const y = (i: number) => mid - ((mid - 8) * rows[i].margin) / bound
  c.font = '12px sans-serif'
  c.fillStyle = '#796b57'
  c.fillText('黑', 2, 16)
  c.fillText('白', 2, h - 6)
  c.strokeStyle = '#79654966'
  c.beginPath()
  c.moveTo(inset, mid)
  c.lineTo(w - 6, mid)
  c.stroke()
  c.lineJoin = 'round'
  c.lineWidth = 1.8
  c.beginPath()
  c.moveTo(x(0), y(0))
  for (let i = 1; i <= last; i++) c.lineTo(x(i), y(i))
  c.strokeStyle = '#453829'
  c.stroke()
  c.lineTo(x(last), mid)
  c.lineTo(x(0), mid)
  const shade = c.createLinearGradient(0, 0, 0, h)
  shade.addColorStop(0, '#45382990')
  shade.addColorStop(0.5, '#45382915')
  shade.addColorStop(0.5, '#fffdf780')
  shade.addColorStop(1, '#fffdf7')
  c.fillStyle = shade
  c.fill()
  c.beginPath()
  c.moveTo(x(current), 2)
  c.lineTo(x(current), h - 2)
  c.lineWidth = 1
  c.strokeStyle = '#ad3926aa'
  c.stroke()
  c.beginPath()
  c.arc(x(current), y(current), 4, 0, Math.PI * 2)
  c.fillStyle = '#ad3926'
  c.fill()
  c.strokeStyle = '#fff8e8'
  c.stroke()
}
