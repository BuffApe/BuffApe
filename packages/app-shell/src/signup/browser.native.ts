import { openAuthSessionAsync } from 'expo-web-browser';

/**
 * A provider's sign-in on a phone: the system's sign-in browser opens it and closes when it comes
 * back to the app's own link (`<product>://`, the scheme its build registers), with a one-time code.
 */

export const returnAddress = (product: string) => `${product}://`;

export async function openSignIn(url: string, back: string): Promise<string | null> {
  const result = await openAuthSessionAsync(url, back);
  return result.type === 'success' ? result.url : null;
}

/** On a phone the answer comes back to `openSignIn`, never to a page. */
export const takeReturnError = (): string | null => null;
