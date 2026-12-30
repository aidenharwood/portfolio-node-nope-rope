/** Joints as base64 millimetres: a sixth of the size of the same thing in JSON */
export function pack(values: ArrayLike<number>, count = values.length): string {
  const out = new Uint8Array(count * 2)
  for (let i = 0; i < count; i++) {
    const v = Math.max(-32768, Math.min(32767, Math.round(values[i]! * 1000)))
    out[i * 2] = v & 255
    out[i * 2 + 1] = (v >> 8) & 255
  }
  let text = ''
  for (const byte of out) text += String.fromCharCode(byte)
  return btoa(text)
}

export function unpack(text: string): Float64Array {
  const bytes = atob(text)
  const out = new Float64Array(bytes.length >> 1)
  for (let i = 0; i < out.length; i++) out[i] = ((bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8)) << 16 >> 16) / 1000
  return out
}
