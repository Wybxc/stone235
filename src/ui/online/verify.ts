interface Widget {
  render(el: HTMLElement, config: Record<string, unknown>): string
  remove(id: string): void
}
declare global {
  interface Window {
    turnstile?: Widget
  }
}
let widget: string | undefined
const dialog = () => document.querySelector<HTMLDialogElement>('#verification')!
export function clearVerification() {
  if (widget !== undefined) window.turnstile?.remove(widget)
  widget = undefined
  dialog().close()
}
export function verify(epoch: string, send: (token: string) => void) {
  clearVerification()
  const el = dialog()
  el.showModal()
  const render = () => {
    if (!el.open) return
    widget = window.turnstile!.render(el.querySelector('section')!, {
      sitekey: '0x4AAAAAAHJcCgeUWne-IJ1h',
      action: 'relay',
      cData: epoch,
      size: 'flexible',
      callback: (token: string) => {
        clearVerification()
        send(token)
      },
    })
  }
  if (window.turnstile) render()
  else {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.onload = render
    script.onerror = () => {
      el.querySelector('section')!.textContent = '验证加载失败'
    }
    document.head.append(script)
  }
}
