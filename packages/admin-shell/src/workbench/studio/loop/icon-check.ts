// The browser's quick look at an icon file before it is sent: a PNG, exactly 1024 by 1024, 1 MB at
// most. It reads the PNG's own header (no decoding), so the answer is the same everywhere. The server
// checks again.

export const ICON_SIZE = 1024;
export const ICON_MAX_BYTES = 1024 * 1024;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type IconProblem =
  | { kind: 'notPng' }
  | { kind: 'tooBig'; megabytes: number }
  | { kind: 'wrongSize'; width: number; height: number };

/** The width and height in a PNG's first chunk, or null when the bytes are not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const first = String.fromCharCode(...bytes.subarray(12, 16));
  if (first !== 'IHDR') return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** What is wrong with the file, or null when it can be sent. */
export function iconProblem(bytes: Uint8Array): IconProblem | null {
  const size = pngSize(bytes);
  if (!size) return { kind: 'notPng' };
  if (bytes.length > ICON_MAX_BYTES)
    return { kind: 'tooBig', megabytes: Math.round((bytes.length / ICON_MAX_BYTES) * 10) / 10 };
  if (size.width !== ICON_SIZE || size.height !== ICON_SIZE)
    return { kind: 'wrongSize', width: size.width, height: size.height };
  return null;
}

/** A file's bytes (FileReader works in every browser and in tests). */
export function readBytes(file: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}
