import reviewURL from '../../engine/review.int8?url'
import engineURL from './generated/stone235_bg.wasm?url'
import modelURL from '../../engine/model.int8?url'

declare const __MODEL_DIGEST__: string

async function download(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw Error('Resource unavailable ' + response.status)
  return response
}

// Vite turns the binary resources into data URLs only for the offline build.
export async function bytes(url: string) {
  if (url.startsWith('data:'))
    return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  return new Uint8Array(await (await download(url)).arrayBuffer())
}

export async function compileEngine() {
  if (engineURL.startsWith('data:')) return WebAssembly.compile(await bytes(engineURL))
  const response = await download(engineURL)
  if (
    WebAssembly.compileStreaming &&
    response.headers.get('content-type')?.toLowerCase() === 'application/wasm'
  )
    return WebAssembly.compileStreaming(response)
  return WebAssembly.compile(await response.arrayBuffer())
}

async function readWeights() {
  const data = await bytes(modelURL)
  if (!data.length || data.length > 1_000_000) throw Error('Invalid model size')
  if (globalThis.crypto?.subtle) {
    const sum = await crypto.subtle.digest('SHA-256', data)
    const hex = Array.from(new Uint8Array(sum), (x) => x.toString(16).padStart(2, '0')).join('')
    if (hex !== __MODEL_DIGEST__) throw Error('Wrong model version')
  }
  return data
}

let model: Promise<Uint8Array | undefined> | undefined
export function loadWeights() {
  return (model ??= readWeights().catch(() => {
    model = undefined
    return undefined
  }))
}

let heads: Promise<Uint8Array | undefined> | undefined
export function loadReviewHeads() {
  return (heads ??= bytes(reviewURL)
    .then((data) => {
      const digest = Array.from(data.subarray(8, 40), (x) => x.toString(16).padStart(2, '0')).join(
        '',
      )
      if (digest !== __MODEL_DIGEST__) throw Error('Review model mismatch')
      return data
    })
    .catch(() => {
      heads = undefined
      return undefined
    }))
}
