import type { Session } from '../game/session'
import { Match } from '../net/match'
import { load, save, random, type Saved } from '../net/store'
import { element as $, button } from './dialogs'

const invitation = /(?:^|#room=)([0-9a-f]{32})\.([12])$/
const messages = {
  undo: '对方申请悔棋',
  finish: '对方申请自动收官',
  again: '交换先后手，再来一局？',
}
export function network(
  s: Session,
  refresh: () => void,
  reviewing: () => boolean,
  canFinish: () => boolean,
  home: () => void,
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
  const lobby = $<HTMLDialogElement>('lobby'),
    proposal = $<HTMLDialogElement>('proposal')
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
  let wasReady = false
  function update() {
    const m = state.match
    if (!m) return
    $('setup').hidden = true
    $('roomPanel').hidden = false
    $('roomState').textContent =
      (m.side === 1 ? '执黑' : '执白') +
      ' · ' +
      (m.ready && m.link.relayed ? '中继已连接' : m.status)
    link.hidden = button('copy').hidden = m.data.role !== 'host' || m.ready
    link.value = location.origin + '/#room=' + m.data.room + '.' + (m.data.black ? 1 : 2)
    button('retry').hidden = m.ready
    button('again').hidden = !m.ready
    button('again').disabled = m.busy
    if (m.incoming) {
      $('question').textContent = messages[m.incoming]
      if (!proposal.open) proposal.showModal()
    } else proposal.close()
    if (m.ready && !wasReady) hide()
    wasReady = m.ready
    refresh()
  }
  let entering = false
  async function enter(data: Saved) {
    if (entering) return
    entering = true
    try {
      await save(data)
      state.match = new Match(s, data, update, reviewing, canFinish)
      history.replaceState(null, '', '#play=' + data.room)
      state.match.link.connect()
      show()
    } catch {
      error('无法恢复对局')
    } finally {
      entering = false
    }
  }
  function fresh(room: string, black: boolean, role: Saved['role']) {
    return enter({ room, role, black, token: random(32), expires: Date.now() + 43200000, log: [] })
  }
  async function setup() {
    $<HTMLDialogElement>('newgame').close()
    button('copy').textContent = '复制邀请链接'
    $('setup').hidden = false
    $('roomPanel').hidden = true
    error('')
    show()
    const saved = await load().catch(() => undefined)
    button('continueRoom').hidden = !saved
    if (saved) button('continueRoom').onclick = () => void enter(saved)
  }
  button('onlineButton').hidden = false
  button('onlineButton').onclick = () => void setup()
  button('roomButton').onclick = show
  button('dismiss').onclick = hide
  button('create').onclick = () => {
    const choice = document.querySelector<HTMLInputElement>('input[name=color]:checked')!.value
    void fresh(
      random(16),
      choice === 'random' ? parseInt(random(1), 16) < 128 : choice === 'black',
      'host',
    )
  }
  button('join').onclick = async () => {
    const parsed = invitation.exec(invite.value.trim())
    if (!parsed) return error('邀请链接无效')
    const saved = await load().catch(() => undefined)
    if (saved?.room === parsed[1]) return enter(saved)
    await fresh(parsed[1], parsed[2] === '2', 'guest')
  }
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
    if (m) {
      m.close()
      void enter(m.data)
    }
  }
  button('again').onclick = () => {
    hide()
    void state.match?.request('again')
  }
  button('leave').onclick = () => {
    state.match?.close()
    state.match = undefined
    void save()
    history.replaceState(null, '', location.pathname)
    hide()
    home()
  }
  button('accept').onclick = () => {
    proposal.close()
    state.match?.answer(true)
  }
  button('reject').onclick = () => {
    proposal.close()
    state.match?.answer(false)
  }
  proposal.oncancel = () => state.match?.answer(false)
  verification.querySelector('button')!.onclick = () => {
    verification.close()
    state.match?.link.cancelVerify()
    show()
  }
  verification.oncancel = () => verification.querySelector('button')!.click()
  window.addEventListener('hashchange', () => {
    if (!state.match && !reviewing() && invitation.test(location.hash)) {
      invite.value = location.href
      void setup()
    }
  })
  window.addEventListener('online', () => {
    const m = state.match
    if (m && (m.status === '已断开' || m.status === '连接失败')) button('retry').click()
  })
  const hash = location.hash
  if (hash === '#online') {
    history.replaceState(null, '', location.pathname)
    void setup()
  } else if (invitation.test(hash)) {
    invite.value = location.href
    void setup()
  } else if (hash.startsWith('#play=')) {
    void load()
      .then((saved) => {
        if (saved?.room === hash.slice(6)) void enter(saved)
      })
      .catch(() => {})
  }
  return state
}
