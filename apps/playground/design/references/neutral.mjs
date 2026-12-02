// Writes `neutral-list.png` beside this file: a synthetic reference picture for the playground's
// design/references.md (grey and blue blocks, never a real product). Pictures stay out of Git, so
// run it once on each computer: `node design/references/neutral.mjs`.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const width = 480;
const height = 300;
const fill = (x, y) => {
  const card = (left, top, w, h) => x >= left && x < left + w && y >= top && y < top + h;
  if (card(24, 24, 96, 252)) return [255, 255, 255];
  if (card(144, 24, 312, 40)) return [91, 111, 153];
  for (let row = 0; row < 4; row++) if (card(144, 84 + row * 52, 312, 40)) return [255, 255, 255];
  return [236, 239, 244];
};
const raw = Buffer.alloc((width * 3 + 1) * height);
for (let y = 0; y < height; y++) {
  raw[y * (width * 3 + 1)] = 0;
  for (let x = 0; x < width; x++) {
    const at = y * (width * 3 + 1) + 1 + x * 3;
    const [r, g, b] = fill(x, y);
    raw[at] = r;
    raw[at + 1] = g;
    raw[at + 2] = b;
  }
}
const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (bytes) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header.set([8, 2, 0, 0, 0], 8);
writeFileSync(
  join(import.meta.dirname, 'neutral-list.png'),
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
