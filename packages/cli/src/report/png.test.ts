import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { stripPng } from './png.ts';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (bytes: Buffer) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = (TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer, badCrc = false) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const end = Buffer.alloc(4);
  end.writeUInt32BE(badCrc ? 1 : crc(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, end]);
};
const ihdr = (colour = 2, interlace = 0, width = 2, height = 2) => {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data[8] = 8;
  data[9] = colour;
  data[12] = interlace;
  return chunk('IHDR', data);
};
/** 2×2 truecolour pixels: two rows of a filter byte and 6 colour bytes. */
const PIXELS = Buffer.alloc(14, 7);
const png = (...middle: Buffer[]) =>
  Buffer.concat([SIGNATURE, ihdr(), ...middle, chunk('IEND', Buffer.alloc(0))]);
const idat = (data = PIXELS) => chunk('IDAT', deflateSync(data));
const text = (bytes: Buffer | null) => bytes?.toString('latin1') ?? '';

describe('the picture is rebuilt from its pixels', () => {
  it('keeps the pixels and drops text, colour chunks, trailing bytes and trailing zlib data', () => {
    const planted = Buffer.concat([
      SIGNATURE,
      ihdr(),
      chunk('tEXt', Buffer.from('Author\0PLANTED-TEXT')),
      chunk('PLTE', Buffer.from('PLANTED-PLTE')),
      chunk('tRNS', Buffer.from('PLANTED-TRNS')),
      chunk('IDAT', Buffer.concat([deflateSync(PIXELS), Buffer.from('PLANTED-ZLIB')])),
      chunk('IEND', Buffer.alloc(0)),
      Buffer.from('PLANTED-TRAILER'),
    ]);
    const rebuilt = stripPng(planted);
    expect(rebuilt).not.toBeNull();
    expect(text(rebuilt)).not.toContain('PLANTED');
    expect(text(rebuilt)).not.toContain('PLTE');
    expect(text(rebuilt)).not.toContain('tRNS');
    expect(stripPng(rebuilt as Buffer)?.equals(rebuilt as Buffer)).toBe(true);
  });

  it.each([
    ['not a PNG', Buffer.from('hello')],
    ['no IEND', Buffer.concat([SIGNATURE, ihdr(), idat()])],
    ['a second IHDR', png(ihdr(), idat())],
    ['data in IEND', Buffer.concat([SIGNATURE, ihdr(), idat(), chunk('IEND', Buffer.from('x'))])],
    ['a bad CRC', png(chunk('IDAT', deflateSync(PIXELS), true))],
    [
      'more pixel bytes than the header says',
      png(idat(Buffer.concat([PIXELS, Buffer.from('PLANTED')]))),
    ],
    ['fewer pixel bytes', png(idat(PIXELS.subarray(2)))],
    ['interlaced', Buffer.concat([SIGNATURE, ihdr(2, 1), idat(), chunk('IEND', Buffer.alloc(0))])],
    [
      'a bad colour type',
      Buffer.concat([SIGNATURE, ihdr(5), idat(), chunk('IEND', Buffer.alloc(0))]),
    ],
    [
      'oversized',
      Buffer.concat([SIGNATURE, ihdr(2, 0, 100_000, 1), idat(), chunk('IEND', Buffer.alloc(0))]),
    ],
    [
      'a palette image without a palette',
      Buffer.concat([SIGNATURE, ihdr(3), idat(), chunk('IEND', Buffer.alloc(0))]),
    ],
  ])('refuses %s', (_name, bytes) => {
    expect(stripPng(bytes)).toBeNull();
  });
});
