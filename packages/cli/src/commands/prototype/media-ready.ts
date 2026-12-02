/// <reference lib="dom" />
// Fonts and pictures a scene page is still loading: the snapshot waits for them before a picture.

/** The longest a scene page waits for its fonts and pictures; then it is shot anyway, with a hint. */
export const MEDIA_WAIT = 10_000;

/**
 * Runs in the page: wait until its fonts are ready and every picture has finished, loaded or
 * failed (a lazy picture loads now: the shot is of the whole page). False when `timeout` ran out
 * first. Self-contained, since Playwright sends it to the page as text.
 */
export async function mediaReady(timeout: number): Promise<boolean> {
  // Layout first, so the fonts the text needs have started loading before `fonts.ready` is read.
  document.body?.getBoundingClientRect();
  const pictures = [...document.images].flatMap((image) => {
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
    return await Promise.race([ready, late]);
  } finally {
    clearTimeout(timer);
  }
}
