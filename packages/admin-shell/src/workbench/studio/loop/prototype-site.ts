const NAMES = ['localhost', '127.0.0.1'];

/**
 * The address to frame. On a page served from this computer, an app on the other spelling
 * (localhost for 127.0.0.1, or the reverse) is framed at the page's own hostname, same port and
 * scheme: both names reach a dev server on this computer, and a frame of the page's own site
 * keeps storage, cookies and scheduling the way the page has them. Any other address stays as given.
 */
export function framedAddress(address: URL, page = window.location.hostname): URL {
  if (page === address.hostname || !NAMES.includes(page) || !NAMES.includes(address.hostname))
    return address;
  const framed = new URL(address.href);
  framed.hostname = page;
  return framed;
}
