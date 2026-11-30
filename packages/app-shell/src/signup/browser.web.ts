/**
 * A provider's sign-in on the web: the page goes to the provider and comes back to the web app,
 * holding the session's cookie, or with `?error=` when it failed.
 */

export const returnAddress = (_product: string) => window.location.origin;

export function openSignIn(url: string, _back: string): Promise<string | null> {
  window.location.assign(url);
  // The page is leaving: nothing comes back here.
  return new Promise(() => undefined);
}

export function takeReturnError(): string | null {
  const url = new URL(window.location.href);
  const error = url.searchParams.get('error');
  if (!error) return null;
  url.searchParams.delete('error');
  window.history.replaceState(window.history.state, '', url.toString());
  return error;
}
