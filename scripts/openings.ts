import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'

// Changing the rules, weights, inference or search invalidates both books.
// Hash the source so building the same game on another OS keeps the book.
export function searchSignature() {
  const hash = createHash('sha256')
  const files = [
    'engine/model.int8',
    'engine/Cargo.toml',
    'engine/Cargo.lock',
    ...readdirSync('engine/src', { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.rs'))
      .map((name) => 'engine/src/' + name.replaceAll('\\', '/')),
    ...['levels', 'worker', 'parallel', 'gpu'].map((name) => 'src/engine/' + name + '.ts'),
  ]
  for (const file of files.sort()) {
    const data = readFileSync(file)
    hash.update(file + '\0' + data.length + '\0').update(data)
  }
  return hash.digest('hex')
}

export function openingDefines() {
  const signature = searchSignature()
  for (const file of ['engine/model.int8', 'engine/openings.bin']) {
    if (statSync(file).size > 1_000_000) throw Error(file + ' exceeds 1 MB')
  }
  const book = readFileSync('engine/openings.bin')
  const header = 'S235R2' + signature
  if (book.subarray(0, header.length).toString() !== header)
    console.warn('Ignoring stale opening book. Current search signature is ' + signature)
  return {
    __OPENING_SIGNATURE__: JSON.stringify(signature),
    __MODEL_DIGEST__: JSON.stringify(
      createHash('sha256').update(readFileSync('engine/model.int8')).digest('hex'),
    ),
  }
}
