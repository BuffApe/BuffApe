import { hasIntl, type IntlFormat } from './intl-support.ts';

/** Native locale data imports, generated from the product's configured languages. */
export type IntlLoaders = Readonly<
  Partial<Record<IntlFormat, readonly (() => Promise<unknown>)[]>>
>;

/** How long startup waits for the polyfills; a stalled import must not leave the app blank. */
const INTL_LOAD_WAIT = 8_000;

let pending: Promise<void> | undefined;
let warned = false;

function warn(error: unknown): void {
  if (warned) return;
  warned = true;
  console.warn('Failed to load native Intl polyfills', error);
}

/** Resolve when `load` settles or the wait ends, whichever is first. The load keeps going. */
function withDeadline(load: Promise<void>): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      warn(new Error(`Native Intl polyfills not loaded after ${INTL_LOAD_WAIT / 1000} s`));
      resolve();
    }, INTL_LOAD_WAIT);
    void load.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Wait for missing Intl APIs on native. Returns undefined when the app can render immediately.
 * The wait is capped: after 8 s startup goes on (one warning) and the load finishes in the background. */
export function ensureIntl(
  locales: readonly string[],
  loaders: IntlLoaders,
): Promise<void> | undefined {
  // Read without the DOM Navigator type: server packages compile this file with Node's types only.
  if ((globalThis as { navigator?: { product?: string } }).navigator?.product !== 'ReactNative')
    return;
  const requested = locales.length > 0 ? [...new Set(locales)] : ['en'];
  if (!pending && hasIntl(requested)) return;

  // Two roots may start together. Install global constructors and their data one root at a time.
  const next = (pending ?? Promise.resolve())
    .then(async () => {
      if (!hasIntl(requested)) {
        // Metro chooses the platform file. Node never reaches this import.
        const { installIntl } = await import('./intl-platform');
        await installIntl(requested, loaders, warn);
      }
    })
    .catch(warn);
  pending = next;
  void next.then(() => {
    if (pending === next) pending = undefined;
  });
  return withDeadline(next);
}
