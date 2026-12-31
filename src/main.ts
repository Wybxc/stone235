import './styles/main.css'
import { compileEngine, loadWeights, loadReviewHeads } from './engine/assets'
import { loadBook } from './engine/openings'
import { initSync } from './engine/generated/stone235'
import { controls } from './ui/controls'

async function main() {
  const engine = compileEngine()
  void loadWeights()
  void loadBook()
  void loadReviewHeads()
  const module = await engine
  initSync({ module })
  controls(module)
}
main().catch((err) => {
  const message = document.getElementById('loadError')!
  message.hidden = false
  message.textContent = 'WebAssembly 引擎加载失败'
  console.error(err)
})
