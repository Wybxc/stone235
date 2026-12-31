import { levels } from '../engine/levels'
import type { Session, Controller } from '../game/session'
export function element<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}
export const button = (id: string) => element<HTMLButtonElement>(id)
export function dialogs(session: Session, refresh: () => void) {
  for (const id of ['rules', 'strategy', 'newgame']) {
    const dialog = element<HTMLDialogElement>(id)
    dialog.querySelector('button')!.onclick = () => dialog.close()
    if (id !== 'newgame') button(id + 'Button').onclick = () => dialog.showModal()
  }
  const chapters = document.querySelectorAll<HTMLElement>('#strategy article h2')
  const menu = element<HTMLSelectElement>('chapters')
  chapters.forEach((heading, i) => menu.add(new Option(heading.textContent!, String(i))))
  menu.onchange = () => {
    if (menu.value) chapters[Number(menu.value)].scrollIntoView({ block: 'start' })
    menu.value = ''
  }
  const form = element<HTMLFormElement>('settings')
  const dialog = element<HTMLDialogElement>('newgame')
  for (const select of form.querySelectorAll<HTMLSelectElement>('.difficulty select')) {
    for (const [i, level] of levels.entries()) select.add(new Option(level.label, String(i + 1)))
  }
  button('local').onclick = () => {
    for (const side of [1, 2] as const) {
      const field = form.elements.namedItem(side === 1 ? 'black' : 'white') as RadioNodeList
      field.value = session.controller(side)
      const level = form.elements.namedItem(
        side === 1 ? 'blackLevel' : 'whiteLevel',
      ) as HTMLSelectElement
      level.value = String(session.difficulty[side])
    }
    dialog.showModal()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    const data = new FormData(form)
    session.start(data.get('black') as Controller, data.get('white') as Controller)
    session.difficulty = { 1: Number(data.get('blackLevel')), 2: Number(data.get('whiteLevel')) }
    dialog.close()
    refresh()
  }
}
