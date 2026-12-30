import './styles/main.css'
import url from './engine/generated/stone235_bg.wasm?url'
import { initSync } from './engine/generated/stone235'
import { controls } from './ui/controls'

async function main() {
  // Decode the embedded bytes directly so offline startup never needs a fetch.
  const bytes = url.startsWith('data:')
    ? Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    : await (await fetch(url)).arrayBuffer()
  const module = await WebAssembly.compile(bytes)
  initSync({ module })
  controls(module)
}
main().catch((err) => {
  const message = document.getElementById('loadError')!
  message.hidden = false
  message.textContent = 'WebAssembly 引擎加载失败'
  console.error(err)
})
