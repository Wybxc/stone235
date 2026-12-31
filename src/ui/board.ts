import { dot, gradient, landscape, wood } from './artwork'
import { element } from './dialogs'
import type { Frame, Side } from '../game/session'
export const board = element<HTMLCanvasElement>('board')
const ctx = board.getContext('2d')!,
  paper = document.createElement('canvas')
export function resize() {
  wood(board, paper)
  landscape(element<HTMLCanvasElement>('land'), false)
  landscape(element<HTMLCanvasElement>('art'), true)
}
export function at(x: number, y: number) {
  return x < 0 || x >= 11 || y < 0 || y >= 11 ? -1 : y * 11 + x
}
export function locate(e: MouseEvent) {
  const r = board.getBoundingClientRect(),
    x = ((e.clientX - r.left) * 12) / r.width - 1,
    y = ((e.clientY - r.top) * 12) / r.height - 1
  return Math.hypot(x - Math.round(x), y - Math.round(y)) < 0.49
    ? at(Math.round(x), Math.round(y))
    : -1
}
export function paint(
  position: Frame,
  mark: number,
  hover: number,
  showDanger: boolean,
  player: Side,
  preview: number,
  ownership?: Float32Array,
  suggested?: number,
) {
  const threats = showDanger ? position.threats : new Set<number>()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(paper, 0, 0)
  ctx.scale(board.width / 1200, board.width / 1200)
  for (let i = 0; i < 121; i++) {
    const x = 100 * ((i % 11) + 1),
      y = 100 * (((i / 11) | 0) + 1),
      p = position.b[i]
    const estimate = ownership?.[i] ?? 0
    if (!p && Math.abs(estimate) > 0.2) ownershipMark(x, y, estimate, 52)
    if (!p && i === mark) {
      dot(ctx, x, y, 34, '#fff6cf99')
      ctx.strokeStyle = '#b72e17'
      ctx.lineWidth = 6
      ctx.stroke()
      dot(ctx, x, y, 10, '#b72e17')
    }
    if (!p && i !== hover) continue
    if (!p && !preview) {
      ctx.strokeStyle = '#b12c17'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(x - 16, y - 16)
      ctx.lineTo(x + 16, y + 16)
      ctx.moveTo(x - 16, y + 16)
      ctx.lineTo(x + 16, y - 16)
      ctx.stroke()
      continue
    }
    ctx.save()
    if (!p) ctx.globalAlpha = 0.4
    ctx.shadowColor = '#36180088'
    ctx.shadowBlur = board.width / 120
    ctx.shadowOffsetY = board.width / 160
    dot(
      ctx,
      x,
      y,
      44,
      gradient(
        ctx.createRadialGradient(x - 14, y - 18, 1, x - 5, y - 7, 53),
        (p || player) === 1
          ? ['#777674', '#383736', '#1c1c1b', '#090909', '#393733']
          : ['#fff', '#fffefa', '#f4f3ed', '#d4cec3', '#b9b2a5'],
      ),
    )
    ctx.restore()
    if (threats.has(i) || (!p && preview === 2)) {
      ctx.save()
      ctx.strokeStyle = p === 1 ? '#ff9971' : '#be321c'
      ctx.lineWidth = p ? 6 : 8
      ctx.beginPath()
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2
        ctx.moveTo(x + 32 * Math.cos(a - 0.56), y + 32 * Math.sin(a - 0.56))
        ctx.arc(x, y, 32, a - 0.56, a + 0.56)
      }
      ctx.stroke()
      ctx.restore()
    }
    if ((p === 1 && estimate < -0.2) || (p === 2 && estimate > 0.2)) {
      ownershipMark(x, y + (i === position.i ? 20 : 0), estimate, 23)
    }
    if (i === position.i) dot(ctx, x, y, 8, p === 1 ? '#ff7651' : '#ba331d')
  }
  if (suggested !== undefined) {
    const x = 100 * ((suggested % 11) + 1)
    const y = 100 * (Math.floor(suggested / 11) + 1)
    ctx.beginPath()
    ctx.arc(x, y, 31, 0, 2 * Math.PI)
    ctx.lineWidth = 15
    ctx.strokeStyle = '#fff8df'
    ctx.stroke()
    ctx.lineWidth = 9
    ctx.strokeStyle = '#00756b'
    ctx.stroke()
  }
}

// Keep undecided intersections clear. A contrasting square on a stone
// means the predicted owner differs from its current color.
function ownershipMark(x: number, y: number, estimate: number, size: number) {
  ctx.save()
  ctx.globalAlpha = Math.abs(estimate)
  ctx.fillStyle = estimate > 0 ? '#211f1c' : '#fffef8'
  ctx.beginPath()
  ctx.roundRect(x - size / 2, y - size / 2, size, size, size * 0.16)
  ctx.fill()
  ctx.restore()
}
