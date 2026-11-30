// Browsers refuse a passkey on a page whose address is an IP number (WebAuthn needs a domain name),
// so a console opened at one (the development default, 127.0.0.1) has nothing to offer.

/** True for an IPv4 dotted quad or an IPv6 literal (`location.hostname` gives it in brackets). */
export function isIpAddress(hostname: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
}

/**
 * Whether to offer adding a passkey on this page. Where passkeys are required the offer stays (the
 * gate already asks for one); otherwise an IP-number address gets none.
 */
export function canOfferPasskey(
  policy: string,
  hostname = globalThis.location?.hostname ?? '',
): boolean {
  return policy === 'require' || !isIpAddress(hostname);
}
