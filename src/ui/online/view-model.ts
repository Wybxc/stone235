import type { Match } from '../../net/match'
import { element as $, button } from '../dialogs'

export function view(m: Match) {
  const retry = ['已断开', '连接失败', '中继不可用', '保存失败', '已在别处连接'].includes(m.status)
  const paired = m.link.paired || m.ready
  const connection = m.ready
    ? '已连接'
    : m.status === '等待对方'
      ? '等待好友重连'
      : ['同步中', '中继中', '直连中', '已断开', '连接中'].includes(m.status)
        ? '正在重连'
        : m.status
  const op = m.incoming || m.data.requested
  const name =
    op && { undo: '悔棋', finish: '自动收官', again: m.game.over ? '再来一局' : '重新开始' }[op]
  const proposal = !m.ready
    ? m.notice
    : m.incoming
      ? '对方申请' +
        name +
        (op === 'undo' ? '，撤销第 ' + m.game.last + ' 手' : op === 'again' ? '，交换先后手' : '')
      : m.data.requested
        ? '等待对方同意' + name
        : m.notice
  const turn = !m.ready
    ? '对局暂停'
    : m.awaiting
      ? typeof m.data.log.at(-1) === 'number'
        ? '等待落子确认'
        : '等待确认'
      : op
        ? '协商中'
        : m.side === m.game.player
          ? '轮到你'
          : '对方落子'
  const prompt = m.ready
    ? m.starting
      ? '正在开局'
      : m.host
        ? m.prepared
          ? '双方已就绪'
          : '等待好友准备'
        : m.prepared
          ? '等待房主开始对局'
          : '请确认准备'
    : m.status === '等待对方'
      ? m.host
        ? '等待好友加入'
        : '等待房主回来'
      : ['直连中', '中继中', '同步中'].includes(m.status)
        ? '正在与好友建立连接'
        : m.status
  return { retry, paired, connection, proposal, turn, prompt }
}

export function renderRoom(m: Match) {
  const v = view(m)
  const black = m.data.black === m.host
  $('seats').hidden = m.started
  for (const seat of ['host', 'guest']) {
    const host = seat === 'host'
    const mine = host === m.host
    const present = mine || v.paired
    const ready = m.ready && (host || m.prepared)
    $(seat + 'Name').textContent = mine ? '你' : present ? '好友' : host ? '房主' : '等待好友'
    $(seat + 'Color').textContent = (black === host ? '黑方' : '白方') + (host ? ' · 房主' : '')
    $(seat + 'Stone').classList.toggle('white', black !== host)
    $(seat + 'Status').classList.toggle('prepared', ready)
    $(seat + 'Status').textContent = ready
      ? '已就绪'
      : !present
        ? host
          ? '离线'
          : '空席'
        : m.ready
          ? '未就绪'
          : mine && !v.paired && m.status !== '等待对方'
            ? '未连接'
            : '已加入'
  }
  $('roomState').textContent = m.started
    ? (m.side === 1 ? '执黑' : '执白') +
      ' · ' +
      (m.ready ? (m.link.relayed ? '中继已连接' : '直连已连接') : m.status)
    : v.prompt
  $('link').hidden = button('copy').hidden =
    !m.host || m.started || m.ready || m.status === '房间已解散'
  button('begin').hidden = !m.host || m.started
  button('begin').disabled = !m.ready || !m.prepared || m.starting
  button('begin').textContent = v.paired ? '开始对局' : '开始对局（1/2）'
  button('readyButton').hidden = m.host || m.started
  button('readyButton').disabled = !m.ready || m.starting
  button('readyButton').textContent = m.prepared ? '取消准备' : '准备'
  button('dismiss').hidden = !m.started
  button('retry').hidden = !v.retry
  button('again').hidden = !m.started || m.game.over
  button('again').disabled = m.busy
  button('away').textContent = m.started ? '暂时离开' : '返回联机'
  button('away').hidden = m.status === '房间已解散'
  button('leave').textContent =
    m.status === '房间已解散' ? '返回联机' : m.host ? '解散房间' : '退出房间'
  $('connection').hidden = !m.started
  $('connection').textContent = '好友对弈 · ' + v.connection
  $('connection').classList.toggle('connected', m.ready)
  $('proposal').hidden = !m.started || !v.proposal
  $('question').textContent = v.proposal
  $('answers').hidden = !m.incoming || !m.ready
}
