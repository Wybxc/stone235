export type Request = {
  id: number
  version: number
  type: 'search' | 'prove'
  difficulty?: number
  opening?: Uint8Array
  weights?: Uint8Array
  moves: Uint8Array
  module: WebAssembly.Module
}
export type Reply = Pick<Request, 'id' | 'version'> &
  ({ type: Request['type']; value: number } | { type: 'checkpoint'; data: Uint8Array })

export type ReviewRequest = {
  type: 'review'
  module: WebAssembly.Module
  moves: Uint8Array
  weights: Uint8Array
  heads: Uint8Array
}

export interface Estimate {
  // Black minus White, with White's displayed one-point compensation.
  margin: number
  ownership: Float32Array
  final: boolean
}
