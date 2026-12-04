/// <reference lib="dom" />
// Fonts and pictures a scene page is still loading: the snapshot waits for them before a picture.

/** The longest a scene page waits for its fonts and pictures; then it is shot anyway, with a hint. */
export const MEDIA_WAIT = 10_000;

/** `ready`: all loaded in time. `failed`: a picture or font failed. `elapsed`: ms spent waiting. */
export interface MediaState {
  ready: boolean;
  failed: boolean;
  elapsed: number;
}

/**
 * Runs in the page: wait until its fonts are ready and every picture has finished, loaded or
 * failed (a lazy picture loads now: the shot is of the whole page). Also say whether any failed
 * and how long the wait took. Self-contained, since Playwright sends it to the page as text.
 */
export async function mediaReady(timeout: number): Promise<MediaState> {
  // Layout first, so the fonts the text needs have started loading before `fonts.ready` is read.
  const start = performance.now();
  document.body?.getBoundingClientRect();
  const images = [...document.images];
  const pictures = images.flatMap((image) => {
    if (image.loading === 'lazy') image.loading = 'eager';
    if (image.complete) return [];
    return [
      new Promise<void>((done) => {
        image.addEventListener('load', () => done(), { once: true });
        image.addEventListener('error', () => done(), { once: true });
      }),
    ];
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((done) => {
    timer = setTimeout(() => done(false), timeout);
  });
  const ready = Promise.all([document.fonts.ready, ...pictures]).then(() => true as const);
  try {
    const finished = await Promise.race([ready, late]);
    const failed =
      images.some((image) => image.naturalWidth === 0) ||
      [...document.fonts].some((font) => font.status === 'error');
    return { ready: finished, failed, elapsed: performance.now() - start };
  } finally {
    clearTimeout(timer);
  }
}
