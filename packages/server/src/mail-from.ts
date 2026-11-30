/** The longest display name one email may carry (a header line stays short). */
export const FROM_NAME_MAX = 78;

/**
 * A display name as plain text: control characters and line breaks become spaces, runs of
 * whitespace collapse, the ends are trimmed. Refused (a short Error) when nothing is left or it is
 * longer than {@link FROM_NAME_MAX}.
 */
export function cleanFromName(name: unknown): string {
  if (typeof name !== 'string') throw new Error('Email fromName must be text');
  const clean = name
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) throw new Error('Email fromName cannot be empty');
  if (clean.length > FROM_NAME_MAX) {
    throw new Error(`Email fromName must be at most ${FROM_NAME_MAX} characters`);
  }
  return clean;
}

/** The address of an email service's `from`, which is `Name <addr>` or a bare address, as written. */
export function fromAddress(from: string): string {
  return /<([^<>]*)>\s*$/.exec(from)?.[1]?.trim() ?? from.trim();
}

/**
 * The From header for one email: the service's address, kept as it is, under `fromName` (cleaned,
 * then quoted as an RFC 5322 quoted-string, so no character of it can end the name, add an address
 * or add a header). A name with non-ASCII characters stays UTF-8 for the provider to encode.
 * Without a name, the service's `from` as it is.
 */
export function fromHeader(from: string, fromName?: string): string {
  if (fromName === undefined) return from;
  const name = cleanFromName(fromName).replace(/[\\"]/g, '\\$&');
  return `"${name}" <${fromAddress(from)}>`;
}

/** One bare `local@domain`: no name, brackets, spaces, commas, quotes or control characters. */
export const BARE_ADDRESS =
  /^[^\s<>@",;:()[\]\\\p{Cc}]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/u;

/** An address's domain, lower-cased. */
export const domainOfAddress = (address: string): string =>
  address.slice(address.lastIndexOf('@') + 1).toLowerCase();

/**
 * The sender for one email (feed it to {@link fromHeader}): the service's `from` as it is, or the
 * mail's own bare address when that is the service's own address or on a domain in `verified`
 * (lower-case names; none for a service that cannot list its domains). Anything else is refused,
 * without echoing the address.
 */
export function fromFor(
  serviceFrom: string,
  mailFrom: string | undefined,
  verified?: ReadonlySet<string>,
): string {
  if (mailFrom === undefined) return serviceFrom;
  if (!BARE_ADDRESS.test(mailFrom)) throw new Error('Email from must be one bare email address');
  if (mailFrom.toLowerCase() === fromAddress(serviceFrom).toLowerCase()) return serviceFrom;
  if (verified?.has(domainOfAddress(mailFrom))) return mailFrom;
  throw new Error(
    "Email from must be the email service's own address or on a domain verified at the service",
  );
}

/**
 * An account's ID as a mail carries it: a lower-case UUID, the form delivery rows and events hold.
 * Never a name, an address or free text.
 */
export const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
