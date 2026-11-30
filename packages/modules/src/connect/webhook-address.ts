import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// BlockList also matches IPv4-mapped IPv6 against the IPv4 ranges.
const publicSpace = new BlockList();
publicSpace.addSubnet('0.0.0.0', 0, 'ipv4');
publicSpace.addSubnet('2000::', 3, 'ipv6');
const reserved = new BlockList();
// Octets describe policy ranges, rather than deployment addresses (ape check public).
for (const [a, b, c, d, prefix] of [
  [0, 0, 0, 0, 8],
  [10, 0, 0, 0, 8],
  [100, 64, 0, 0, 10],
  [127, 0, 0, 0, 8],
  [169, 254, 0, 0, 16],
  [172, 16, 0, 0, 12],
  [192, 0, 0, 0, 24],
  [192, 0, 2, 0, 24],
  [192, 168, 0, 0, 16],
  [198, 18, 0, 0, 15],
  [198, 51, 100, 0, 24],
  [203, 0, 113, 0, 24],
  [224, 0, 0, 0, 4],
  [240, 0, 0, 0, 4],
] as const)
  reserved.addSubnet([a, b, c, d].join('.'), prefix, 'ipv4');
for (const [address, prefix] of [
  ['2001::', 32], // Teredo can embed a non-public IPv4 destination.
  ['2001:2::', 48],
  ['2001:10::', 28],
  ['2001:20::', 28],
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4 can embed a non-public IPv4 destination.
  ['3fff::', 20],
] as const)
  reserved.addSubnet(address, prefix, 'ipv6');

function isPublic(address: string): boolean {
  const family = isIP(address);
  if (!family || address.includes('%')) return false;
  const type = family === 4 ? 'ipv4' : 'ipv6';
  return publicSpace.check(address, type) && !reserved.check(address, type);
}

type RefusalReason = 'httpsRequired' | 'publicAddressRequired' | 'urlCredentials';

export class WebhookRefused extends Error {
  readonly reason: RefusalReason;

  constructor(reason: RefusalReason) {
    super(reason);
    this.reason = reason;
  }
}

/** Check immutable URL policy; return whether development's local HTTP exception applies. */
export function checkWebhookUrl(target: URL, environment: string): boolean {
  const local =
    environment === 'development' &&
    target.protocol === 'http:' &&
    (target.hostname === 'localhost' || target.hostname === '127.0.0.1');
  if (target.protocol !== 'https:' && !local) throw new WebhookRefused('httpsRequired');
  if (target.username || target.password) throw new WebhookRefused('urlCredentials');
  return local;
}

/** Resolve afresh for every attempt; return every address the transport may connect to. */
export async function webhookAddress(target: URL, environment: string): Promise<string[]> {
  const local = checkWebhookUrl(target, environment);
  const host = target.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  const allowed = (address: string) =>
    local ? address === '127.0.0.1' || address === '::1' : isPublic(address);
  if (!addresses.length || addresses.some(({ address }) => !allowed(address))) {
    throw new WebhookRefused('publicAddressRequired');
  }
  return addresses.map(({ address }) => address);
}
