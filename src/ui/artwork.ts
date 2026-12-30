let seed = 182
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
export function dot(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  f: string | CanvasGradient,
) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = f
  c.fill()
}
export function gradient(g: CanvasGradient, colors: string[]) {
  colors.forEach((s, i) => g.addColorStop(i / (colors.length - 1), s))
  return g
}
export function wood(board: HTMLCanvasElement, paper: HTMLCanvasElement) {
  seed = 123
  const n =
    (board.width =
    board.height =
    paper.width =
    paper.height =
      Math.round(board.clientWidth * Math.max(2, devicePixelRatio)))
  const c = paper.getContext('2d')!
  c.scale(n / 1200, n / 1200)
  c.fillStyle = gradient(c.createLinearGradient(0, 0, 960, 1250), [
    '#e6af68',
    '#f6d396',
    '#eabd7a',
    '#f2c988',
    '#d89b52',
  ])
  c.fillRect(0, 0, 1200, 1200)
  for (let k = 0; k < 3300; k++) {
    let y = rand() * 1280 - 40
    c.beginPath()
    c.moveTo(0, y)
    for (let x = 0; x <= 1200; x += 10)
      c.lineTo(
        x,
        y + 5 * Math.sin(x / 137 + y / 38) + 11 * Math.sin(x / 430 + y / 73) + rand() * 1.4,
      )
    c.strokeStyle = rand() < 0.5 ? '#7138080a' : '#fffade19'
    c.lineWidth = rand() ** 5 * 7 + 0.5
    c.stroke()
  }
  for (const [d, w, col] of [
    [3, 6, '#ffefbfaa'],
    [25, 2, '#93591c88'],
    [30, 1, '#fff0baa6'],
  ] as const) {
    c.beginPath()
    c.roundRect(d, d, 1200 - 2 * d, 1200 - 2 * d, 18)
    c.strokeStyle = col
    c.lineWidth = w
    c.stroke()
  }
  c.strokeStyle = '#563414'
  c.lineWidth = 2
  for (let v = 100; v <= 1100; v += 100) {
    c.beginPath()
    c.moveTo(v, 100)
    c.lineTo(v, 1100)
    c.moveTo(100, v)
    c.lineTo(1100, v)
    c.stroke()
  }
  for (const [x, y] of [
    [3, 3],
    [9, 3],
    [6, 6],
    [3, 9],
    [9, 9],
  ])
    dot(c, x * 100, y * 100, 8, '#4c2b10')
}
export function landscape(c: HTMLCanvasElement, mini: boolean) {
  const w = c.clientWidth,
    h = c.clientHeight
  if (!w || !h) return
  c.width = w * 2
  c.height = h * 2
  const a = c.getContext('2d')!
  a.scale(2, 2)
  seed = mini ? 45 : 67
  if (mini) {
    dot(a, w * 0.68, h * 0.31, Math.min(w * 0.082, h * 0.19), '#c34a32')
    a.strokeStyle = '#423d32'
    a.lineWidth = 1.3
    for (const [x, y, r] of [
      [0.28, 0.27, 8],
      [0.37, 0.18, 6],
      [0.43, 0.32, 5],
    ]) {
      a.beginPath()
      a.moveTo(w * x - r, h * y - r * 0.45)
      a.quadraticCurveTo(w * x, h * y - r * 0.2, w * x, h * y + 2)
      a.quadraticCurveTo(w * x + 2, h * y - r * 0.55, w * x + r, h * y - r * 0.6)
      a.stroke()
    }
  }
  for (let k = 0; k < 5; k++) {
    let noise = 0
    const f = mini ? 1 : 2,
      base = mini ? 0.54 + k * 0.097 : 0.73 + k * 0.067
    const g = a.createLinearGradient(0, h * (base - 0.2), 0, h * (base + 0.09))
    g.addColorStop(0, mini ? '#343e39' : '#887756')
    g.addColorStop(1, '#b8b29b00')
    a.fillStyle = g
    for (let x = 0; x < w; x += 0.5) {
      const t = x / w
      noise = 0.93 * noise + rand() - 0.5
      const y =
        h *
          (base +
            0.092 * Math.sin(t * 9 * f + k * 4) +
            0.039 * Math.sin(t * 23 * f + k * 3) +
            0.019 * Math.cos(t * 51 * f + k) +
            0.009 * Math.sin(t * 135 * f) +
            (mini ? 0 : 0.26 * Math.sin(t * 3.14))) +
        noise
      a.globalAlpha =
        (mini ? 0.42 + k * 0.117 : 0.17) *
        (0.75 + rand() * 0.25) *
        (mini ? Math.min(1, t * 6, (1 - t) * 6) : 1)
      a.fillRect(x, y, 0.6, h)
    }
  }
}
