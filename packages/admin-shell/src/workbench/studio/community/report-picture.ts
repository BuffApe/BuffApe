// The report's picture (C9): the studio's tab captured with the browser's one "share this tab"
// prompt, and the person's boxes burned into the pixels before anything is sent. A box is a part of
// the picture in fractions (0 to 1), so it holds at any drawn size.

export type HideBox = { x: number; y: number; w: number; h: number };

export const MAX_PICTURE = 2 * 1024 * 1024;

const canvasOf = (width: number, height: number) =>
  Object.assign(document.createElement('canvas'), { width, height });

/** One frame of this tab, as a PNG data URL; undefined when the person said no or it can't. */
export async function captureTab(): Promise<string | undefined> {
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
      preferCurrentTab: true,
    } as DisplayMediaStreamOptions);
    const video = Object.assign(document.createElement('video'), { muted: true });
    video.srcObject = stream;
    await video.play();
    const canvas = canvasOf(video.videoWidth, video.videoHeight);
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  } finally {
    for (const track of stream?.getTracks() ?? []) track.stop();
  }
}

const loaded = (src: string) =>
  new Promise<HTMLImageElement>((done, failed) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = failed;
    image.src = src;
  });

/** Bytes a base64 string holds. */
export const base64Bytes = (text: string) =>
  Math.floor((text.length * 3) / 4) - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);

const STEPS = 6;
const SHRINK = 0.75;

/**
 * The picture with every box filled in solid, as base64 PNG (no data URL prefix), made smaller in
 * steps until it is 2 MB at most; refused (`too big`) when even the smallest step is over.
 */
export async function burnBoxes(src: string, boxes: readonly HideBox[]): Promise<string> {
  const image = await loaded(src);
  let scale = 1;
  for (let step = 0; step < STEPS; step++, scale *= SHRINK) {
    const canvas = canvasOf(
      Math.max(1, Math.round(image.naturalWidth * scale)),
      Math.max(1, Math.round(image.naturalHeight * scale)),
    );
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Pixels, not a theme: a hidden part is plain black in every look.
    context.fillStyle = '#000';
    for (const { x, y, w, h } of boxes)
      context.fillRect(x * canvas.width, y * canvas.height, w * canvas.width, h * canvas.height);
    const png = canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
    if (base64Bytes(png) <= MAX_PICTURE) return png;
  }
  throw new Error('too big');
}

/** A pasted or attached file, as a data URL, when it is a PNG of 2 MB at most. */
export function pictureFile(file: File): Promise<string | undefined> {
  if (file.type !== 'image/png' || file.size > MAX_PICTURE) return Promise.resolve(undefined);
  return new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(typeof reader.result === 'string' ? reader.result : undefined);
    reader.onerror = () => done(undefined);
    reader.readAsDataURL(file);
  });
}

/** A box from a drag inside the drawn picture, in fractions of it. */
export function boxFrom(
  rect: { left: number; top: number; width: number; height: number },
  from: { x: number; y: number },
  to: { x: number; y: number },
): HideBox {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const x1 = clamp((from.x - rect.left) / rect.width);
  const x2 = clamp((to.x - rect.left) / rect.width);
  const y1 = clamp((from.y - rect.top) / rect.height);
  const y2 = clamp((to.y - rect.top) / rect.height);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}
