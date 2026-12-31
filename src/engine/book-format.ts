export const bookMagic = 'S235R1'

// Each prefix-compressed record stores two key lengths, a little-endian
// u16 payload length, the key suffix and the checkpoint itself.
export function unpackBook(data: Uint8Array, signature: string) {
  const rows = new Map<string, Uint8Array>()
  const header = bookMagic + signature
  if (data.length > 1_000_000 || !header.split('').every((c, i) => data[i] === c.charCodeAt(0)))
    return rows
  let key = ''
  for (let i = header.length; i < data.length;) {
    const keep = data[i++],
      suffix = data[i++]
    const size = data[i++] | (data[i++] << 8)
    if (keep > key.length || keep + suffix > 20 || size < 5 || i + suffix + size > data.length)
      throw Error('Invalid opening record')
    key = key.slice(0, keep) + String.fromCharCode(...data.subarray(i, i + suffix))
    i += suffix
    rows.set(key, data.subarray(i, i + size))
    i += size
  }
  return rows
}
