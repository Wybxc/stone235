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
