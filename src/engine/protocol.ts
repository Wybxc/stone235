export type Request = {
  id: number
  version: number
  type: 'search' | 'prove'
  difficulty?: number
  opening?: Uint8Array
  alternative?: number[]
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

export type Grade = '疑问手' | '失误' | '严重失误' | '败着' | '可多得' | '待确认'

export interface Comment {
  point: number
  grade?: Grade
  loss?: number
  // Present only between the initial comparison and the rotated check.
  pending?: number
}

export interface Inspect {
  type: 'inspect'
  index: number
  prior?: Comment
}
