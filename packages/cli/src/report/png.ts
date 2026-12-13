import { deflateSync, inflateSync } from 'node:zlib';

/**
 * A report's picture, rebuilt so only its pixels can go (C9). The header is checked, the pixel data
 * inflated and required to be exactly as long as the header says, then deflated again into one
 * IDAT; a palette stays only for a palette image. Every other chunk, a bad CRC, an interlaced or
 * oversized image and any byte after IEND are dropped or refused: nothing can ride along.
 */

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Bit depths each colour type allows, and its channels. */
const COLOUR: Record<number, { depths: number[]; channels: number }> = {
  0: { depths: [1, 2, 4, 8, 16], channels: 1 },
  2: { depths: [8, 16], channels: 3 },
  3: { depths: [1, 2, 4, 8], channels: 1 },
  4: { depths: [8, 16], channels: 2 },
  6: { depths: [8, 16], channels: 4 },
};
const MAX_SIDE = 16_384;
const MAX_PIXELS = 40_000_000;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: Buffer) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

type Chunk = { type: string; data: Buffer };

/** The chunks up to IEND, each with a good CRC; null when the file is not that. */
function chunks(bytes: Buffer): Chunk[] | null {
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) return null;
  const out: Chunk[] = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > bytes.length) return null;
    const typed = bytes.subarray(at + 4, end - 4);
    if (crc32(typed) !== bytes.readUInt32BE(end - 4)) return null;
    const type = bytes.toString('latin1', at + 4, at + 8);
    out.push({ type, data: bytes.subarray(at + 8, end - 4) });
    at = end;
    if (type === 'IEND') return out;
  }
  return null;
}

/** The rebuilt PNG, or null when it is not a whole, plain, non-interlaced PNG. */
export function stripPng(bytes: Buffer): Buffer | null {
  const all = chunks(bytes);
  const [ihdr] = all ?? [];
  if (!all || ihdr?.type !== 'IHDR' || ihdr.data.length !== 13) return null;
  if (all.filter((c) => c.type === 'IHDR').length !== 1) return null;
  if ((all.at(-1) as Chunk).data.length !== 0) return null;
  const width = ihdr.data.readUInt32BE(0);
  const height = ihdr.data.readUInt32BE(4);
  const [depth, type, compression, filter, interlace] = ihdr.data.subarray(8);
  const colour = COLOUR[type as number];
  if (!colour?.depths.includes(depth as number) || compression || filter || interlace) return null;
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS)
    return null;
  const palettes = all.filter((c) => c.type === 'PLTE');
  const palette = palettes[0];
  if (
    type === 3 &&
    (palettes.length !== 1 || !palette || palette.data.length % 3 || palette.data.length > 768)
  )
    return null;
  const rowBytes = 1 + Math.ceil((width * colour.channels * (depth as number)) / 8);
  const expected = rowBytes * height;
  let pixels: Buffer;
  try {
    const data = Buffer.concat(all.filter((c) => c.type === 'IDAT').map((c) => c.data));
    pixels = inflateSync(data, { maxOutputLength: expected + 1 });
  } catch {
    return null;
  }
  if (pixels.length !== expected) return null;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr.data),
    ...(type === 3 && palette ? [chunk('PLTE', palette.data)] : []),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
