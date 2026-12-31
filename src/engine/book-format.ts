export const bookMagic = 'S235R2'

// Each prefix-compressed record stores two key lengths, a little-endian
// u16 payload length, the key suffix and the checkpoint itself.
// The high bit of the prefix length adds a 10-byte finalist record.
// These statistics are never passed to the checkpoint decoder.
export function unpackBook(data: Uint8Array, signature: string, pairs?: Map<string, number[]>) {
  const rows = new Map<string, Uint8Array>()
  const header = bookMagic + signature
  if (data.length > 1_000_000 || !header.split('').every((c, i) => data[i] === c.charCodeAt(0)))
    return rows
  let key = ''
  for (let i = header.length; i < data.length;) {
    const flags = data[i++],
      keep = flags & 127,
      suffix = data[i++]
    const size = data[i++] | (data[i++] << 8)
    if (keep > key.length || keep + suffix > 20 || size < 5 || i + suffix + size > data.length)
      throw Error('Invalid opening record')
    key = key.slice(0, keep) + String.fromCharCode(...data.subarray(i, i + suffix))
    i += suffix
    const end = i + size
    if (flags & 128) {
      if (size < 15) throw Error('Invalid opening pair')
      const view = new DataView(data.buffer, data.byteOffset + i, 10)
      const pair = [data[i], data[i + 1], view.getFloat32(2, true), view.getFloat32(6, true)]
      if (pair[0] > 120 || pair[1] > 120 || pair[0] === pair[1] || !pair.every(Number.isFinite))
        throw Error('Invalid opening finalists')
      pairs?.set(key, pair)
      i += 10
    }
    rows.set(key, data.subarray(i, end))
    i = end
  }
  return rows
}
