import { landscape } from './artwork'
import { network } from './network'
import { Session, type Side } from '../game/session'
import { Replay } from '../game/replay'
import { Task } from '../engine/client'
import { element as $, button, dialogs } from './dialogs'
import { board, locate, at, paint, resize } from './board'

export function controls(module: WebAssembly.Module) {
  const s = new Session()
  const search = new Task(module, () => s.version),
    proof = new Task(module, () => s.version)
  const hint = button('hint'),
    finish = button('finish'),
    resume = button('resume')
  const progress = $<HTMLInputElement>('progress')
  let replay: Replay | undefined, timer: number | undefined
  let danger = false,
    hints = false,
    hover = -1,
    mark = -1
  const main = document.querySelector('main')!
  const atHome = () => main.classList.contains('home')
  function showHome(keep = false) {
    cancel()
    if (s.finishing) s.stopFinish()
    main.classList.add('home')
    button('continueLocal').hidden = !keep
    landscape($<HTMLCanvasElement>('land'), false)
    landscape($<HTMLCanvasElement>('mountains'), true)
  }
  function showGame() {
    if (atHome()) {
      main.classList.remove('home')
      resize()
    }
    refresh()
  }
  const net = network(
    s,
    () => {
      if (!replay) showGame()
    },
    () => !!replay,
    () => !finish.hidden,
    showHome,
  )
  const canPlay = () =>
    !atHome() && !replay && !s.finishing && !s.over && !s.bot() && (!net.match || net.match.canMove)
  function draw() {
    const preview = hover >= 0 && canPlay() ? s.preview(hover, danger) : 0
    paint(replay ? s.at(replay.index) : s.current, mark, hover, danger, s.player, preview)
  }
  function scores(n: number, active: number) {
    document.querySelectorAll('.row').forEach((row, i) => {
      row.classList.toggle('active', active === i + 1)
      row.querySelector('b')!.textContent = net.match
        ? net.match.side === i + 1
          ? '你'
          : '对方'
        : s.bot((i + 1) as Side)
          ? '电脑'
          : s.same
            ? '玩家'
            : '你'
      // The extra half point breaks ties for White but is not a displayed point.
      row.querySelector('strong')!.textContent = String(Math.floor(s.at(n).scores[i]))
    })
  }
  function showFinish(show: boolean) {
    finish.hidden = !show
    finish.textContent = s.finishing ? '停止收官' : '自动收官'
    $('gameTools').classList.toggle('ready', show)
  }
  function cancel() {
    window.clearTimeout(timer)
    proof.cancel()
    search.cancel()
    showFinish(false)
    mark = hover = -1
    hints = false
  }
  function put(i: number) {
    if (replay) return
    if (net.match) net.match.place(i)
    else if (s.place(i)) refresh()
  }
  function analyze() {
    const label = hint.querySelector('span')!
    hint.setAttribute('aria-pressed', String(hints))
    label.textContent = hints ? (mark < 0 ? '计算中…' : '隐藏推荐') : 'AI 推荐'
    if (net.match || s.finishing || s.over || s.paused || (!s.bot() && (!hints || mark >= 0)))
      return
    const start = performance.now()
    search.run('search', s.moves, (i) => {
      if (s.bot())
        timer = window.setTimeout(() => put(i), Math.max(0, 520 - performance.now() + start))
      else {
        mark = i
        label.textContent = '隐藏推荐'
        draw()
      }
    })
  }
  function refresh(saved?: Replay) {
    cancel()
    if (saved) {
      mark = saved.mark
      hints = saved.hints
    }
    const side = s.player === 1 ? '黑方' : '白方'
    const match = net.match
    const status = match
      ? !match.ready
        ? match.status
        : match.data.requested
          ? '等待确认'
          : match.side === s.player
            ? '轮到你'
            : '对方落子'
      : s.finishing
        ? '收官中'
        : s.paused
          ? '已暂停'
          : s.same
            ? side + (s.bot() ? '思考中' : '落子')
            : s.bot()
              ? '电脑思考中'
              : '轮到你'
    const [black, white] = s.current.scores
    $('turn').textContent = s.over
      ? black > white
        ? '黑方胜'
        : '白方胜'
      : (s.pass ? (s.pass === 1 ? '黑' : '白') + '方停着 · ' : '') + status
    $('count').textContent = '第 ' + (s.last + (s.over ? 0 : 1)) + ' 手'
    scores(s.last, s.over ? 0 : s.player)
    button('review').disabled = !s.last
    button('undo').disabled = !s.last || !!match?.busy
    button('roomButton').hidden = !match
    button('homeButton').hidden = !!match

    resume.hidden = s.over || s.finishing || (!s.paused && !(s.same && s.bot()))
    resume.textContent = s.paused ? '继续' : '暂停'
    hint.hidden = !!match || !resume.hidden
    hint.disabled = !canPlay()
    board.style.cursor = canPlay() ? 'pointer' : 'default'
    draw()
    analyze()
    if (s.over) return
    if (s.finishing) {
      showFinish(true)
      timer = window.setTimeout(() => {
        if (s.finishStep()) refresh()
      }, 220)
    } else if (!match?.busy && s.current.b.filter((x) => !x).length <= 30) {
      proof.run('prove', s.moves, (winner) => showFinish(winner !== 0))
    }
  }
  function renderReplay() {
    if (!replay) return
    const { index: n, last, playing } = replay
    const m = s.at(n)
    progress.value = String(n)
    progress.setAttribute('aria-valuetext', n ? '第 ' + n + ' 手' : '开局')
    button('first').disabled = button('previous').disabled = !n
    button('last').disabled = button('next').disabled = n === last
    $('autoplay').textContent = playing ? '暂停' : '播放'
    $('turn').textContent =
      '回放 · ' +
      (n ? (m.p === 1 ? '黑棋' : '白棋') : '开局') +
      (m.taken.length ? ' 提' + m.taken.length : '')
    $('count').textContent = n + ' / ' + last + ' 手'
    scores(n, n ? m.p : 0)
    draw()
  }
  function seek(n: number) {
    replay?.seek(n)
    renderReplay()
  }
  function tools(on: boolean) {
    $('gameTools').hidden = $('gameActions').hidden = !on
    $('timeline').hidden = $('transport').hidden = on
  }
  $('review').onclick = () => {
    if (s.finishing) s.stopFinish()
    replay = new Replay(s.last, hints, mark)
    cancel()
    tools(false)
    board.style.cursor = 'default'
    progress.max = String(s.last)
    renderReplay()
    progress.focus({ preventScroll: true })
  }
  $('returnGame').onclick = () => {
    replay?.stop()
    const saved = replay
    replay = undefined
    tools(true)
    refresh(saved)
    $('review').focus({ preventScroll: true })
  }
  progress.oninput = () => seek(progress.valueAsNumber)
  $('first').onclick = () => seek(0)
  $('last').onclick = () => seek(s.last)
  $('previous').onclick = () => seek(replay!.index - 1)
  $('next').onclick = () => seek(replay!.index + 1)
  $('autoplay').onclick = () => replay?.toggle(renderReplay)
  $('danger').onclick = () => {
    danger = !danger
    $('danger').setAttribute('aria-checked', String(danger))
    draw()
  }
  finish.onclick = () => {
    if (finish.hidden || replay || s.over) return
    if (net.match) {
      void net.match.request('finish')
      return
    }
    if (s.finishing) s.stopFinish()
    else {
      s.finishing = true
      s.paused = false
    }
    refresh()
  }
  hint.onclick = () => {
    hints = !hints
    mark = hover = -1
    search.cancel()
    draw()
    analyze()
  }
  resume.onclick = () => {
    s.paused = !s.paused
    refresh()
  }
  $('undo').onclick = () => {
    if (net.match) {
      void net.match.request('undo')
      return
    }
    s.undo()
    refresh()
  }
  dialogs(s, showGame)
  button('homeButton').onclick = () => showHome(true)
  button('continueLocal').onclick = showGame
  $('home').inert = false
  board.onclick = (e) => {
    if (canPlay()) put(locate(e))
  }
  function point(e: PointerEvent) {
    if (!canPlay() || (e.pointerType === 'touch' && (!danger || !e.isPrimary))) return
    const i = locate(e)
    if (i !== hover) {
      hover = i
      draw()
    }
  }
  board.onpointerdown = board.onpointermove = point
  board.onpointerup = board.onpointercancel = (e) => {
    if (e.pointerType === 'touch' && hover !== -1) {
      hover = -1
      draw()
    }
  }
  board.onpointerleave = () => {
    hover = -1
    draw()
  }
  document.onkeydown = (e) => {
    if (atHome() || document.querySelector('dialog[open]')) return
    if (replay) {
      const shortcut: Record<string, string> = {
        Escape: 'returnGame',
        ArrowLeft: 'previous',
        ArrowRight: 'next',
        Home: 'first',
        End: 'last',
        ' ': 'autoplay',
      }
      if (e.key === ' ' && e.target instanceof HTMLButtonElement) return
      if (shortcut[e.key]) {
        e.preventDefault()
        $(shortcut[e.key]).click()
      }
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      $('undo').click()
      return
    }
    if (!canPlay() || e.target !== board) return
    if (e.key === 'Enter') {
      put(hover)
      return
    }
    const dirs: Record<string, number[]> = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    const delta = dirs[e.key]
    if (delta) {
      e.preventDefault()
      const j = hover < 0 ? 60 : at((hover % 11) + delta[0], ((hover / 11) | 0) + delta[1])
      if (j >= 0) hover = j
      draw()
    }
  }
  window.onresize = () => {
    if (atHome()) return showHome(!button('continueLocal').hidden)
    resize()
    draw()
  }
  showHome()
}
