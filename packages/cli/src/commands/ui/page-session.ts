/// <reference lib="dom" />
import { workbenchApi } from '@buffcore/contracts/workbench';

// The recovery door in admin-shell uses the same tab-only storage key.
const key = 'ape.studio.token';

/** Only the local page calls this; a host keeps its own door and URL handling. */
export async function localTabToken(): Promise<string> {
  const url = new URL(location.href);
  const token = url.searchParams.get('token') ?? '';
  if (url.searchParams.has('token')) {
    url.searchParams.delete('token');
    history.replaceState(history.state, '', url);
  }
  try {
    // window.open copies the opener's sessionStorage; that is not a fresh admission.
    if (window.opener) {
      sessionStorage.removeItem(key);
      window.opener = null;
    }
    if (!token) return sessionStorage.getItem(key) ?? '';
    const answer = await fetch(workbenchApi.state, {
      headers: { [workbenchApi.tokenHeader]: token },
    });
    if (answer.ok) sessionStorage.setItem(key, token);
    else sessionStorage.removeItem(key);
  } catch {
    // Unavailable storage or network must not prevent the ordinary in-memory door.
  }
  return token;
}
