export type ZipEntryInput = {
  name: string
  content: string
}

const CRC32_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC32_TABLE[i] = c >>> 0
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str)
}

export function createZipBytes(entries: ZipEntryInput[]): Uint8Array {
  const localChunks: Uint8Array[] = []
  const centralChunks: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.name)
    const dataBytes = encodeUtf8(entry.content)
    const checksum = crc32(dataBytes)

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const localView = new DataView(localHeader.buffer)
    localView.setUint32(0, 0x04034b50, true) // Local file header signature
    localView.setUint16(4, 20, true) // Version needed (2.0)
    localView.setUint16(6, 0x0800, true) // UTF-8 filename flag
    localView.setUint16(8, 0, true) // Compression method: Store (0)
    localView.setUint16(10, 0, true) // Last mod time
    localView.setUint16(12, 0, true) // Last mod date
    localView.setUint32(14, checksum, true) // CRC-32
    localView.setUint32(18, dataBytes.length, true) // Compressed size
    localView.setUint32(22, dataBytes.length, true) // Uncompressed size
    localView.setUint16(26, nameBytes.length, true) // File name length
    localView.setUint16(28, 0, true) // Extra field length
    localHeader.set(nameBytes, 30)

    localChunks.push(localHeader, dataBytes)

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const centralView = new DataView(centralHeader.buffer)
    centralView.setUint32(0, 0x02014b50, true) // Central dir header signature
    centralView.setUint16(4, 20, true) // Version made by
    centralView.setUint16(6, 20, true) // Version needed
    centralView.setUint16(8, 0x0800, true) // UTF-8 flag
    centralView.setUint16(10, 0, true) // Compression method: Store
    centralView.setUint16(12, 0, true) // Mod time
    centralView.setUint16(14, 0, true) // Mod date
    centralView.setUint32(16, checksum, true) // CRC-32
    centralView.setUint32(20, dataBytes.length, true) // Compressed size
    centralView.setUint32(24, dataBytes.length, true) // Uncompressed size
    centralView.setUint16(28, nameBytes.length, true) // File name length
    centralView.setUint16(30, 0, true) // Extra length
    centralView.setUint16(32, 0, true) // Comment length
    centralView.setUint16(34, 0, true) // Disk start
    centralView.setUint16(36, 0, true) // Internal file attributes
    centralView.setUint32(38, 0, true) // External file attributes
    centralView.setUint32(42, offset, true) // Relative offset of local header
    centralHeader.set(nameBytes, 46)

    centralChunks.push(centralHeader)
    offset += localHeader.length + dataBytes.length
  }

  let centralSize = 0
  for (const chunk of centralChunks) {
    centralSize += chunk.length
  }

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22)
  const eocdView = new DataView(eocd.buffer)
  eocdView.setUint32(0, 0x06054b50, true)
  eocdView.setUint16(4, 0, true)
  eocdView.setUint16(6, 0, true)
  eocdView.setUint16(8, entries.length, true)
  eocdView.setUint16(10, entries.length, true)
  eocdView.setUint32(12, centralSize, true)
  eocdView.setUint32(16, offset, true)
  eocdView.setUint16(20, 0, true)

  const totalLength = offset + centralSize + eocd.length
  const output = new Uint8Array(totalLength)
  let cursor = 0

  for (const chunk of localChunks) {
    output.set(chunk, cursor)
    cursor += chunk.length
  }
  for (const chunk of centralChunks) {
    output.set(chunk, cursor)
    cursor += chunk.length
  }
  output.set(eocd, cursor)

  return output
}
