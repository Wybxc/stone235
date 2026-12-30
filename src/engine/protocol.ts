export type Request = {
  id: number
  version: number
  type: 'search' | 'prove'
  moves: Uint8Array
  module: WebAssembly.Module
}
export type Reply = Pick<Request, 'id' | 'version' | 'type'> & { value: number }
