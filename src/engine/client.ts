import WorkerClass from './worker?worker&inline'
import type { Request, Reply } from './protocol'

export class Task {
  private worker?: Worker
  private id = 0
  constructor(
    private module: WebAssembly.Module,
    private version: () => number,
  ) {}
  cancel() {
    this.worker?.terminate()
    this.worker = undefined
  }
  run(type: Request['type'], moves: Uint8Array, receive: (value: number) => void) {
    this.cancel()
    const worker = (this.worker = new WorkerClass())
    const request: Request = {
      type,
      moves,
      id: ++this.id,
      version: this.version(),
      module: this.module,
    }
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (
        worker !== this.worker ||
        data.id !== this.id ||
        data.type !== type ||
        data.version !== this.version()
      )
        return
      this.cancel()
      receive(data.value)
    }
    worker.postMessage(request)
  }
}
