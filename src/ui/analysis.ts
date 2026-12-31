import { WorkerClass } from '../engine/client'
import { loadReviewHeads, loadWeights } from '../engine/assets'
import type { Comment, Estimate, Grade, Inspect, ReviewRequest } from '../engine/protocol'
import type { Replay } from '../game/replay'
import { button, element } from './dialogs'

const colors: Record<Grade, string> = {
  疑问手: '#a57805',
  失误: '#cd5c13',
  严重失误: '#bd2722',
  败着: '#841341',
  可多得: '#796b57',
  待确认: '#796b57',
}
const inset = 24
type Marker = { index: number; x: number; y: number; color: string }

export function analysis(module: WebAssembly.Module, seek: (n: number) => void, draw: () => void) {
  const panel = element('analysis'),
    toggle = button('ownership')
  const label = element('forecastLabel'),
    value = element('margin')
  const chart = element<HTMLCanvasElement>('trend')
  let worker: Worker | undefined, active: Replay | undefined, rows: Estimate[] | undefined
  const cache = new WeakMap<Replay['frames'][number], Comment>()
  let cached: { key: Replay['frames'][number]; rows: Estimate[] } | undefined
  let show = true
  const previous = button('prevMistake'),
    next = button('nextMistake')
  const progress = element<HTMLProgressElement>('reviewProgress')
  const suggestion = element('suggestion'),
    grade = element('grade')
  let queue: number[] = []
  let markers: Marker[] = []
  function comment(i: number) {
    return active && cache.get(active.frames[i])
  }
  function stop() {
    worker?.terminate()
    worker = undefined
    progress.style.visibility = 'hidden'
  }
  function close() {
    active = rows = undefined
    stop()
    markers = []
    panel.hidden = true
  }

  function fail() {
    stop()
    grade.textContent = '分析不可用'
    if (!rows) label.textContent = ''
  }

  // Dispatch just one comparison at a time. Scrubbing takes priority over
  // the background queue without cancelling an almost finished comparison.
  function dispatch() {
    if (!worker || !active) return
    const index = queue.includes(active.index) ? active.index : queue[0]
    if (!index) return stop()
    const prior = comment(index)
    const replay = active
    worker.onmessage = ({ data }: MessageEvent<Comment>) => {
      if (active !== replay) return
      cache.set(replay.frames[index], data)
      if (data.pending === undefined) queue.splice(queue.indexOf(index), 1)
      render()
      if (index === replay.index) draw()
      dispatch()
    }
    worker.postMessage({ type: 'inspect', index, prior } satisfies Inspect)
  }

  async function open(replay: Replay) {
    close()
    active = replay
    panel.hidden = false
    previous.disabled = next.disabled = toggle.disabled = true
    previous.onclick = next.onclick = null
    label.textContent = '分析中…'
    for (const field of [suggestion, grade, element('mistakes'), value]) field.textContent = ''
    chart.getContext('2d')!.clearRect(0, 0, chart.width, chart.height)
    const key = replay.frames[replay.last]
    queue = replay.frames
      .map((_, i) => i)
      .filter((i) => i && (!comment(i) || comment(i)?.pending !== undefined))
    if (cached?.key === key && !queue.length) {
      rows = cached.rows
      toggle.disabled = false
      render()
      draw()
      return
    }
    const [weights, heads] = await Promise.all([loadWeights(), loadReviewHeads()])
    if (active !== replay) return
    if (!weights || !heads) return fail()
    try {
      worker = new WorkerClass()
      worker.onmessage = ({ data }: MessageEvent<Estimate[]>) => {
        if (active !== replay) return
        if (data.length !== replay.last + 1) return fail()
        rows = data
        cached = { key, rows }
        const priority = (i: number) =>
          (data[i - 1].margin - data[i].margin) * (replay.frames[i].p === 1 ? 1 : -1)
        queue.sort((a, b) => priority(b) - priority(a))
        toggle.disabled = false
        progress.style.visibility = 'visible'
        render()
        draw()
        dispatch()
      }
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
    const { index, last } = active
    const { margin, final } = rows[index]
    label.textContent = final ? '终局' : '预计分差'
    const amount = Math.abs(margin).toFixed(final ? 0 : 1)
    value.textContent = Number(amount)
      ? (margin > 0 ? '黑 +' : '白 +') + amount
      : final
        ? '平局白胜'
        : '持平'
    const info = comment(index)
    suggestion.textContent = info
      ? 'AI ' + String.fromCharCode(65 + (info.point % 11)) + (1 + Math.floor(info.point / 11))
      : ''
    grade.style.color = info?.grade ? colors[info.grade] : ''
    if (info?.grade) {
      const loss = info.loss!
      const points = Number.isInteger(loss) ? String(loss) : loss.toFixed(1)
      grade.textContent =
        info.grade === '可多得'
          ? '可多得 ' + points + ' 分'
          : info.grade === '待确认'
            ? info.grade
            : info.grade + ' −' + points
    } else
      grade.textContent = !index
        ? ''
        : info?.pending !== undefined
          ? '复核中…'
          : info
            ? ''
            : worker
              ? '分析中…'
              : '分析不可用'
    progress.max = last || 1
    progress.value = last - queue.length
    markers = trend(chart, rows, index, comment)
    const back = markers.filter((m) => m.index < index).at(-1)
    const ahead = markers.find((m) => m.index > index)
    previous.disabled = !back
    next.disabled = !ahead
    previous.onclick = back ? () => seek(back.index) : null
    next.onclick = ahead ? () => seek(ahead.index) : null
    element('mistakes').textContent = markers.length + ' 处'
  }
  toggle.onclick = () => {
    show = !show
    toggle.setAttribute('aria-checked', String(show))
    draw()
  }
  function select(e: PointerEvent) {
    if (!active || !rows) return
    const box = chart.getBoundingClientRect()
    if (e.type === 'pointerdown') {
      const distance = (m: Marker) =>
        Math.hypot(e.clientX - box.left - m.x, e.clientY - box.top - m.y)
      const hit = markers
        .filter((m) => distance(m) <= 9)
        .sort((a, b) => distance(a) - distance(b))[0]
      if (hit) return seek(hit.index)
    }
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
    suggestion: () => (active ? comment(active.index)?.point : undefined),
    ownership: () => (active && show ? rows?.[active.index].ownership : undefined),
  }
}

function trend(
  canvas: HTMLCanvasElement,
  rows: Estimate[],
  current: number,
  comment: (i: number) => Comment | undefined,
): Marker[] {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = window.devicePixelRatio || 1
  if (!w || !h) return []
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
  const markers: Marker[] = []
  for (let i = 1; i <= last; i++) {
    const grade = comment(i)?.grade
    if (!grade || grade === '可多得' || grade === '待确认') continue
    markers.push({ index: i, x: x(i), y: y(i), color: colors[grade] })
    c.beginPath()
    c.arc(x(i), y(i), 4, 0, Math.PI * 2)
    c.fillStyle = colors[grade]
    c.fill()
    c.lineWidth = 1
    c.strokeStyle = '#fff8e8'
    c.stroke()
  }
  c.beginPath()
  c.moveTo(x(current), 2)
  c.lineTo(x(current), h - 2)
  c.lineWidth = 1
  c.strokeStyle = '#ad3926aa'
  c.stroke()
  c.beginPath()
  c.arc(x(current), y(current), 4, 0, Math.PI * 2)
  c.fillStyle = markers.find((m) => m.index === current)?.color ?? '#ad3926'
  c.fill()
  c.strokeStyle = '#fff8e8'
  c.stroke()
  return markers
}
