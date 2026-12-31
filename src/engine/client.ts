import WorkerClass from './worker?worker'
import { loadWeights } from './assets'
import type { Request, Reply } from './protocol'
import { OpeningBook } from './openings'
import { inverse, transform } from './variation'

export class Task {
  private book = new OpeningBook()
  private worker?: Worker
  private busy = false
  private hasModel = false
  private id = 0
  constructor(
    private module: WebAssembly.Module,
    private version: () => number,
    private onFailure?: () => void,
  ) {}
  cancel() {
    // Reuse the warmed-up network between moves. In-flight WASM calls
    // are cancelled by terminating the worker.
    if (this.busy) this.dispose()
  }
  dispose() {
    this.worker?.terminate()
    this.worker = undefined
    this.hasModel = false
    this.busy = false
  }
  run(
    type: Request['type'],
    moves: Uint8Array,
    receive: (value: number) => void,
    difficulty?: number,
    seed?: number,
  ) {
    this.cancel()
    const worker = (this.worker ??= new WorkerClass())
    this.busy = true
    const plan = this.book.plan(moves, type === 'search' ? difficulty : undefined, seed)
    const { key } = plan
    const request: Request = {
      type,
      moves: plan.moves,
      alternative: plan.alternative,
      difficulty,
      id: ++this.id,
      version: this.version(),
      module: this.module,
    }
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (worker !== this.worker || data.id !== this.id || !this.busy) return
      if (data.type === 'checkpoint') {
        if (key && data.version === this.version()) this.book.save(key, data.data)
        return
      }
      if (data.type !== type) return
      this.busy = false
      if (type === 'prove') this.dispose()
      if (data.version === this.version())
        receive(plan.symmetry ? transform(data.value, inverse(plan.symmetry)) : data.value)
    }
    const current = () =>
      worker === this.worker &&
      request.id === this.id &&
      this.busy &&
      request.version === this.version()
    const fail = () => {
      if (!current()) return
      this.dispose()
      this.onFailure?.()
    }
    worker.onerror = fail
    const send = (weights?: Uint8Array) => {
      if (!current()) return
      if (type === 'search' && !this.hasModel) {
        if (!weights) return fail()
        request.weights = weights
        this.hasModel = true
      }
      if (key) request.opening = this.book.lookup(key)
      worker.postMessage(request)
    }
    if (type === 'search' && !this.hasModel) void loadWeights().then(send)
    else send()
  }
}

export { WorkerClass }
