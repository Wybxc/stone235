import * as verificationUI from './verify'
import { renderRoom } from './view-model'
import { Match } from '../../net/match'
import { load, save, random, type Saved } from '../../net/store'
import { element as $, button } from '../dialogs'

const invitation = /(?:^|#room=)([0-9a-f]{32})\.([12])$/
export function network(
  refresh: () => void,
  canFinish: () => Promise<boolean>,
  home: () => void,
  atHome: () => boolean,
) {
  const state: { match?: Match } = {}
  if (
    !['stone235.wybxc.cc', 'stone235.pages.dev'].includes(location.hostname) ||
    !window.RTCPeerConnection ||
    !window.indexedDB
  ) {
    if (
      location.protocol === 'file:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1'
    ) {
      button('onlineButton').onclick = () =>
        window.open('https://stone235.wybxc.cc/#online', '_blank', 'noopener')
    } else button('onlineButton').disabled = true
    return state
  }
  const lobby = $<HTMLDialogElement>('lobby')
  const invite = $<HTMLInputElement>('invite'),
    link = $<HTMLInputElement>('link')
  const verification = $<HTMLDialogElement>('verification')
  const error = (msg: string) => {
    $('netError').textContent = msg
  }
  const hide = () => lobby.close()
  const show = () => {
    if (!lobby.open) lobby.showModal()
  }
  let playing = false
  let feedbackTimer: number | undefined
  function update() {
    const m = state.match
    if (!m) return
    $('setup').hidden = true
    $('roomPanel').hidden = false
    $('lobbyTitle').textContent = m.started ? '房间详情' : '等待室'
    $('joining').hidden = true
    renderRoom(m)
    clearTimeout(feedbackTimer)
    if (m.ready && m.notice && !m.incoming && !m.data.requested) {
      feedbackTimer = window.setTimeout(() => {
        if (state.match !== m) return
        m.notice = ''
        renderRoom(m)
      }, 4500)
    }
    if (m.started) {
      if (!playing || m.incoming) hide()
      playing = true
      refresh()
    } else show()
  }
  let entering = false
  function waiting() {
    $<HTMLDialogElement>('newgame').close()
    $('lobbyTitle').textContent = '等待室'
    $('setup').hidden = $('roomPanel').hidden = true
    $('joining').hidden = false
    $('joining').textContent = '正在进入房间…'
    button('dismiss').hidden = true
    button('copy').textContent = '复制邀请链接'
    error('')
    show()
  }
  async function enter(data: Saved, pending = false) {
    if (entering || state.match) return
    waiting()
    entering = true
    error('')
    lobby.inert = true
    try {
      // Keep the previous game until the signalling service accepts the guest seat.
      await save(data, pending ? 'pending' : 'current')
      if (location.hash === '#online') history.pushState(null, '', '#play=' + data.room)
      state.match = new Match(data, update, verificationUI, canFinish, pending)
      link.value = location.origin + '/#room=' + data.room + '.' + (data.black ? 1 : 2)
      history.replaceState({ online: true }, '', '#play=' + data.room)
      state.match.link.connect()
    } catch {
      state.match?.close()
      state.match = undefined
      failed('无法恢复对局，请检查网站存储')
    } finally {
      lobby.inert = false
      entering = false
    }
  }
  function fresh(room: string, black: boolean, role: Saved['role']) {
    return enter(
      {
        room,
        role,
        black,
        started: false,
        token: random(32),
        expires: Date.now() + 43200000,
        log: [],
      },
      role === 'guest',
    )
  }
  function failed(message: string) {
    waiting()
    $('joining').textContent = message
    button('dismiss').hidden = false
    button('dismiss').textContent = '返回联机'
    button('dismiss').setAttribute('aria-label', '返回联机')
  }
  async function setup() {
    $('joining').hidden = true
    $('lobbyTitle').textContent = '联机对弈'
    invite.value = ''
    button('dismiss').textContent = '✕'
    button('dismiss').setAttribute('aria-label', '关闭')
    button('dismiss').hidden = false
    button('continueRoom').hidden = true
    $<HTMLDialogElement>('newgame').close()
    button('copy').textContent = '复制邀请链接'
    $('setup').hidden = false
    $('roomPanel').hidden = true
    error('')
    show()
    const saved = await load().catch(() => undefined)
    button('continueRoom').hidden = !saved
    if (saved)
      button('continueRoom').onclick = async () => {
        const current = await load().catch(() => undefined)
        if (!lobby.open || $('setup').hidden) return
        if (current) return enter(current)
        button('continueRoom').hidden = true
        error('房间已过期或本机没有此对局')
      }
  }
  button('onlineButton').hidden = false
  button('onlineButton').onclick = () => {
    history.pushState({ online: true }, '', '#online')
    void setup()
  }
  button('roomButton').onclick = show
  function back() {
    if (entering) return
    if (state.match?.started) hide()
    else if (location.hash === '#online' && !$('joining').hidden) void setup()
    else history.back()
  }
  lobby.oncancel = (e) => {
    e.preventDefault()
    back()
  }
  button('dismiss').onclick = back
  button('begin').onclick = () => void state.match?.begin()
  button('readyButton').onclick = () => state.match?.prepare()
  button('create').onclick = () => {
    const choice = document.querySelector<HTMLInputElement>('input[name=color]:checked')!.value
    void fresh(
      random(16),
      choice === 'random' ? parseInt(random(1), 16) < 128 : choice === 'black',
      'host',
    )
  }
  async function join(value: string) {
    const parsed = invitation.exec(value)
    if (!parsed) return error('邀请链接无效')
    if (entering || state.match) return
    waiting()
    const from = location.href
    try {
      const [saved, pending] = await Promise.all([load(), load('pending')])
      if (from !== location.href || !lobby.open) return
      if (saved?.room === parsed[1]) return enter(saved)
      if (pending?.room === parsed[1]) return enter(pending, true)
      await fresh(parsed[1], parsed[2] === '2', 'guest')
    } catch {
      failed('无法读取房间记录，请检查网站存储')
    }
  }
  button('join').onclick = () => void join(invite.value.trim())
  button('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link.value)
      button('copy').textContent = '已复制'
    } catch {
      link.focus()
      link.select()
    }
  }
  button('retry').onclick = () => {
    const m = state.match
    if (m) m.link.retryNow()
  }
  button('rematch').onclick = button('again').onclick = () => {
    hide()
    void state.match?.request('again')
  }
  function exit(permanent: boolean, navigating = false) {
    const m = state.match
    if (!m || entering) return
    if (permanent && m.status !== '房间已解散') {
      if (
        !window.confirm(
          m.host ? '解散房间并清除本机记录？' : '退出后双方都无法恢复对局，确定退出？',
        )
      )
        return
      m.link.leave()
    }
    m.close()
    state.match = undefined
    if (permanent)
      void save(undefined, m.pending ? 'pending' : 'current').catch(
        () => void setup().then(() => error('无法清除房间记录')),
      )

    hide()
    $('connection').hidden = $('proposal').hidden = true
    if (playing) home()
    playing = false
    if (!navigating) history.back()
  }
  button('away').onclick = () => (state.match?.started ? exit(false) : back())
  button('exitMatch').onclick = button('leave').onclick = () => exit(true)
  button('accept').onclick = () => state.match?.answer(true)
  button('reject').onclick = () => state.match?.answer(false)
  verification.querySelector('button')!.onclick = () => {
    verification.close()
    state.match?.link.cancelVerify()
    show()
  }
  verification.oncancel = () => verification.querySelector('button')!.click()
  window.addEventListener('online', () => {
    const m = state.match
    if (m && (m.status === '已断开' || m.status === '连接失败')) button('retry').click()
  })
  async function route(initial = false) {
    const hash = location.hash
    if (state.match) {
      if (state.match.started || entering) {
        history.pushState({ online: true }, '', '#play=' + state.match.data.room)
        return
      }
      exit(false, true)
    }
    if (!atHome()) return
    if (!hash) {
      hide()
      return
    }
    // A direct invitation has the same Back path as entering through the menu.
    if (invitation.test(hash) || hash.startsWith('#play=') || hash === '#online') {
      if (initial && !history.state?.online) {
        history.replaceState(null, '', location.pathname + location.search)
        history.pushState({ online: true }, '', '#online')
        if (hash !== '#online') history.pushState({ online: true }, '', hash)
      } else if (invitation.test(hash) && !initial) {
        history.replaceState({ online: true }, '', '#online')
        history.pushState({ online: true }, '', hash)
      }
      if (hash === '#online') return setup()
      if (invitation.test(hash)) return join(hash)
      waiting()
      try {
        const [saved, pending] = await Promise.all([load(), load('pending')])
        if (location.hash !== hash) return
        if (saved?.room === hash.slice(6)) return enter(saved)
        if (pending?.room === hash.slice(6)) return enter(pending, true)
        failed('房间已过期或本机没有此对局')
      } catch {
        failed('无法读取房间记录，请检查网站存储')
      }
    }
  }
  window.addEventListener('hashchange', () => void route())
  void route(true)
  return state
}
