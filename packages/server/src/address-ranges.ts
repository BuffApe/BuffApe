import { BlockList, isIP } from 'node:net';

// The ranges the guard refuses (docs/plans/address-guard.md). Octets describe policy ranges,
// rather than deployment addresses (ape check public).
const reserved4 = new BlockList();
for (const [a, b, c, d, prefix] of [
  [0, 0, 0, 0, 8], // this network
  [10, 0, 0, 0, 8],
  [100, 64, 0, 0, 10], // carrier-grade NAT (includes 100.100.100.200, a cloud's metadata)
  [127, 0, 0, 0, 8],
  [168, 63, 129, 16, 32], // a cloud's control endpoint that looks public
  [169, 254, 0, 0, 16], // link-local (includes 169.254.169.254, the metadata address)
  [172, 16, 0, 0, 12],
  [192, 0, 0, 0, 24],
  [192, 0, 2, 0, 24],
  [192, 88, 99, 0, 24],
  [192, 168, 0, 0, 16],
  [198, 18, 0, 0, 15],
  [198, 51, 100, 0, 24],
  [203, 0, 113, 0, 24],
  [224, 0, 0, 0, 4], // multicast
  [240, 0, 0, 0, 4], // reserved, and the limited broadcast
] as const)
  reserved4.addSubnet([a, b, c, d].join('.'), prefix, 'ipv4');

// Pinned snapshot of IANA IPv6 global unicast allocations (2026-11-19).
const allocated6 = new BlockList();
for (const [address, prefix] of [
  ['2001::', 16],
  ['2003::', 18],
  ['2400::', 12],
  ['2600::', 12],
  ['2610::', 23],
  ['2620::', 23],
  ['2800::', 12],
  ['2a00::', 12],
  ['2c00::', 12],
] as const)
  allocated6.addSubnet(address, prefix, 'ipv6');

// Keep the special-purpose exclusions even when the allocation list already excludes them.
const reserved6 = new BlockList();
for (const [address, prefix] of [
  ['2001::', 23], // protocol assignments, Teredo among them
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4 carries an IPv4
  ['3fff::', 20],
] as const)
  reserved6.addSubnet(address, prefix, 'ipv6');

function isIsatap(address: string): boolean {
  // The URL parser converts dotted tails to hex. Expand :: to locate the interface ID.
  const [left, right] = new URL(`http://[${address}]/`).hostname.slice(1, -1).split('::');
  const start = left ? left.split(':') : [];
  const end = right ? right.split(':') : [];
  const groups = [...start, ...Array<string>(8 - start.length - end.length).fill('0'), ...end];
  return (groups[4] === '0' || groups[4] === '200') && groups[5] === '5efe';
}

/** Whether this text is an IP address a person's typed host may connect to. */
export function isPublicAddress(address: string): boolean {
  if (address.includes('%')) return false; // a zone id
  const family = isIP(address);
  if (family === 4) return !reserved4.check(address, 'ipv4');
  if (family !== 6) return false;
  return (
    allocated6.check(address, 'ipv6') && !reserved6.check(address, 'ipv6') && !isIsatap(address)
  );
}
