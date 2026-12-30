import type { Seat } from './link'
export const operations = ['undo', 'finish', 'again'] as const
export type Operation = (typeof operations)[number]
export type Action = number | Operation
export interface Saved extends Seat {
  started: boolean
  starting?: boolean
  black: boolean
  log: Action[]
  expires: number
  requested?: Operation
}
let db: Promise<IDBDatabase> | undefined
function open() {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('stone235', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('games')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
export async function load(key: 'current' | 'pending' = 'current'): Promise<Saved | undefined> {
  const d = await open()
  return new Promise((resolve, reject) => {
    const req = d.transaction('games').objectStore('games').get(key)
    req.onsuccess = () => resolve(req.result?.expires > Date.now() ? req.result : undefined)
    req.onerror = () => reject(req.error)
  })
}
export async function save(data?: Saved, key: 'current' | 'pending' = 'current') {
  const snapshot = data && structuredClone(data)
  const d = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction('games', 'readwrite')
    const store = tx.objectStore('games')
    if (snapshot) store.put(snapshot, key)
    else store.delete(key)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
export function random(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
