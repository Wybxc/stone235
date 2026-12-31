import bindings from './generated/stone235.js?raw'
import type { PolicyNet } from './generated/stone235'

// WebKit can reject nested blob workers when the parent came from a local
// file. Use a self-contained ES module. Only the generated bindings are
// duplicated here; the compiled WASM is sent by structured clone.
const entry =
  bindings +
  `
let model
self.onmessage = ({data}) => {
  if (!model) {
    initSync({ module: data.module })
    model = new PolicyNet(data.weights)
  }
  const values = model.infer(data.x)
  self.postMessage(values, [values.buffer])
}
`
let source: string | undefined

const inputSize = 121 * 20
const outputSize = 122
const cores = navigator.hardwareConcurrency || 1
const maxThreads = Math.min(8, Math.floor(cores / 2))

export class CpuBatch {
  private helpers: Worker[] = []
  private disabled = false

  constructor(
    private module: WebAssembly.Module,
    private weights: Uint8Array,
  ) {}

  // Partition a single logical batch. A failure repeats that entire batch
  // locally, so scheduling cannot alter the tree or consume extra visits.
  async infer(net: PolicyNet, x: Float32Array) {
    const n = x.length / inputSize
    const lanes = Math.min(maxThreads, n)
    if (this.disabled || lanes < 2) return net.infer(x)
    const result = new Float32Array(n * outputSize)
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const existing = this.helpers.length
      source ??= 'data:text/javascript;charset=utf-8,' + encodeURIComponent(entry)
      while (this.helpers.length < lanes - 1) {
        this.helpers.push(new Worker(source, { type: 'module', name: 'stone235-inference' }))
      }
      const tasks: Promise<void>[] = []
      for (let i = 1; i < lanes; i++) {
        const start = Math.floor((n * i) / lanes)
        const end = Math.floor((n * (i + 1)) / lanes)
        const inputs = x.slice(inputSize * start, inputSize * end)
        const module = i <= existing ? undefined : this.module
        const worker = this.helpers[i - 1]
        tasks.push(
          new Promise<void>((resolve, reject) => {
            worker.onerror = (event) => {
              event.preventDefault()
              reject(Error('Inference worker failed'))
            }
            worker.onmessageerror = () => reject(Error('Inference transfer failed'))
            worker.onmessage = ({ data }: MessageEvent<Float32Array>) => {
              if (
                !(data instanceof Float32Array) ||
                data.length !== (end - start) * outputSize ||
                !data.every(Number.isFinite)
              ) {
                reject(Error('Invalid CPU batch'))
                return
              }
              result.set(data, start * outputSize)
              resolve()
            }
            worker.postMessage({ module, weights: module ? this.weights : undefined, x: inputs }, [
              inputs.buffer,
            ])
          }),
        )
      }
      result.set(net.infer(x.subarray(0, Math.floor(n / lanes) * inputSize)))
      await Promise.race([
        Promise.all(tasks),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(Error('CPU timeout')), 3000)
        }),
      ])
      return result
    } catch {
      this.disabled = true
      for (const worker of this.helpers) worker.terminate()
      this.helpers = []
      return net.infer(x)
    } finally {
      clearTimeout(timeout)
      for (const worker of this.helpers) {
        worker.onmessage = null
        worker.onerror = null
        worker.onmessageerror = null
      }
    }
  }
}
