import fsp from 'node:fs/promises'
import sodium from 'sodium-universal'
import b4a from 'b4a'

export const CHUNK = 256 * 1024
export const HASH = 32
export const MAX_FILE = 64 * 1024 ** 3
const TAG = b4a.from('ghostwire-file-v1')

export function blake (...bufs) {
  const out = b4a.alloc(HASH)
  sodium.crypto_generichash_batch(out, bufs)
  return out
}

export const chunkCount = size => Math.max(1, Math.ceil(size / CHUNK))
export const chunkSize = (size, i) => Math.max(0, Math.min(CHUNK, size - i * CHUNK))

/** A file's address: the hash of its size plus every chunk hash. */
export function rootOf (size, leaves) {
  const len = b4a.alloc(8)
  len.writeBigUInt64LE(BigInt(size))
  return blake(TAG, len, leaves)
}

export async function hashFile (file, size, { onProgress, aborted } = {}) {
  const n = chunkCount(size)
  const leaves = b4a.alloc(n * HASH)
  const buf = b4a.alloc(CHUNK)
  const fh = await fsp.open(file, 'r')
  try {
    for (let i = 0; i < n; i++) {
      if (aborted?.()) throw new Error('aborted')
      const want = chunkSize(size, i)
      const got = await readFull(fh, buf, want, i * CHUNK)
      if (got !== want) throw new Error('file changed while hashing')
      leaves.set(blake(buf.subarray(0, want)), i * HASH)
      onProgress?.(want)
    }
  } finally { await fh.close() }
  return { root: b4a.toString(rootOf(size, leaves), 'hex'), leaves }
}

export async function readFull (fh, buf, length, position) {
  let off = 0
  while (off < length) {
    const { bytesRead } = await fh.read(buf, off, length - off, position + off)
    if (!bytesRead) break
    off += bytesRead
  }
  return off
}

export function verifyChunk (leaves, i, data) {
  return b4a.equals(blake(data), leaves.subarray(i * HASH, (i + 1) * HASH))
}
