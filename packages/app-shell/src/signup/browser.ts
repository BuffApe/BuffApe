/**
 * Where a provider's sign-in opens, and where it comes back to. Metro never takes this file: it
 * takes `browser.web.ts` on the web and `browser.native.ts` on phones. Here (Node, tests) there is
 * no browser to open.
 */

/** The address a provider's sign-in comes back to. */
export const returnAddress = (product: string) => `${product}://`;

/**
 * Open a provider's sign-in at `url`. On a phone, the address it came back to (`back`, with the
 * one-time code or the error), or null when the person closed it; the web leaves the page.
 */
export async function openSignIn(_url: string, _back: string): Promise<string | null> {
  throw new Error('No browser here to sign in with a provider');
}

/** A provider's sign-in that came back to the web app failed: why, read once. */
export const takeReturnError = (): string | null => null;
