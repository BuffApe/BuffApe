import type { UploadFile, UploadsConfig } from '@buffcore/modules/uploads';

/**
 * The playground's uploads: an image on a note (PNG or JPEG, up to 5 MB, kept 30 days). Its
 * processing removes what an image says besides its pixels (text, the camera's EXIF with where
 * it was taken, comments), so only the picture is kept. Products process theirs (a tutoring app:
 * redact a child's schoolwork). Content media (publish's library) are the product's own, kept
 * until removed, and added by its writers and editors.
 */
/** Every kind keeps only the picture. */
const strip = async (file: UploadFile) => stripMetadata(file);

export const uploads: UploadsConfig = {
  kinds: {
    note_image: {
      types: ['image/png', 'image/jpeg'],
      maxMb: 5,
      keepDays: 30,
      process: strip,
    },
    content_media: {
      types: ['image/png', 'image/jpeg'],
      maxMb: 5,
      keepDays: null,
      owner: 'product',
      roles: ['writer', 'editor'],
      process: strip,
    },
  },
};

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** The PNG chunks that draw the picture; every other chunk (tEXt, eXIf, tIME, …) goes. */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT']);

/** The image without its metadata; throws when it isn't the PNG or JPEG it says it is. */
export function stripMetadata(file: UploadFile): UploadFile {
  const bytes = file.type === 'image/png' ? stripPng(file.bytes) : stripJpeg(file.bytes);
  return { bytes, type: file.type };
}

function stripPng(bytes: Uint8Array): Uint8Array {
  if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) throw new Error('Not a PNG image');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + view.getUint32(at);
    if (end > bytes.length) throw new Error('A PNG chunk runs past the end');
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (PNG_KEEP.has(type)) kept.push(bytes.subarray(at, end));
    at = end;
    if (type === 'IEND') return join(kept);
  }
  throw new Error('A PNG image without its end');
}

/** JPEG: drop APP1–APP15 (EXIF, XMP, …) and comments before the image data; keep the rest. */
function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Not a JPEG image');
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= bytes.length) {
    const marker = bytes[at + 1] as number;
    if (bytes[at] !== 0xff) throw new Error('A JPEG segment without its marker');
    // Start of scan: the image data runs from here to the end.
    if (marker === 0xda) return join([...kept, bytes.subarray(at)]);
    const end = at + 2 + (((bytes[at + 2] as number) << 8) | (bytes[at + 3] as number));
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) kept.push(bytes.subarray(at, end));
    at = end;
  }
  throw new Error('A JPEG image without its image data');
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
