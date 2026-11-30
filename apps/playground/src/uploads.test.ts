import { describe, expect, it } from 'vitest';
import { stripMetadata, uploads } from './uploads.ts';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(
    parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)),
  );
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
/** A PNG chunk: its length, type, data and a CRC (not checked here). */
const chunk = (type: string, data: number[]) => [
  0,
  0,
  0,
  data.length,
  ...[...type].map((c) => c.charCodeAt(0)),
  ...data,
  0,
  0,
  0,
  0,
];

/** A note's image keeps its picture and loses what else it says (text, EXIF, comments). */
describe('note images', () => {
  const process = uploads.kinds.note_image?.process;

  it('drops a PNG’s text and EXIF chunks and keeps the ones that draw it', async () => {
    const image = bytes(
      PNG,
      chunk('IHDR', [1, 2]),
      chunk(
        'tEXt',
        [...'GPS 1,2'].map((c) => c.charCodeAt(0)),
      ),
      chunk('eXIf', [9]),
      chunk('IDAT', [3, 4, 5]),
      chunk('IEND', []),
    );
    const out = await process?.({ bytes: image, type: 'image/png' }, null as never, null as never);
    expect(out?.type).toBe('image/png');
    expect([...(out?.bytes ?? [])]).toEqual([
      ...PNG,
      ...chunk('IHDR', [1, 2]),
      ...chunk('IDAT', [3, 4, 5]),
      ...chunk('IEND', []),
    ]);
  });

  it('drops a JPEG’s APP1 (EXIF) and comments, and keeps its header and image data', () => {
    const app0 = [0xff, 0xe0, 0, 4, 1, 2];
    const exif = [0xff, 0xe1, 0, 4, 7, 7];
    const comment = [0xff, 0xfe, 0, 3, 8];
    const scan = [0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9];
    const image = bytes([0xff, 0xd8], app0, exif, comment, scan);
    const out = stripMetadata({ bytes: image, type: 'image/jpeg' });
    expect([...out.bytes]).toEqual([0xff, 0xd8, ...app0, ...scan]);
  });

  it('refuses a file that isn’t the image it says it is, or is cut short', () => {
    const strip =
      (type: string, ...parts: (number[] | string)[]) =>
      () =>
        stripMetadata({ bytes: bytes(...parts), type });
    expect(strip('image/png', 'GIF89a')).toThrow('Not a PNG image');
    expect(strip('image/png', PNG, [0, 0, 1, 0], 'IDAT', [0, 0, 0, 0])).toThrow(
      'runs past the end',
    );
    expect(strip('image/png', PNG, chunk('IHDR', [1]))).toThrow('without its end');
    expect(strip('image/jpeg', [1, 2, 3])).toThrow('Not a JPEG image');
    expect(strip('image/jpeg', [0xff, 0xd8, 0x00, 0xe0, 0, 2])).toThrow('without its marker');
    expect(strip('image/jpeg', [0xff, 0xd8, 0xff, 0xe0, 0, 2])).toThrow('without its image data');
  });
});
