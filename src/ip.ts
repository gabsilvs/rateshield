import { isIPv4, isIPv6 } from 'net';

/** Expands an IPv6 address to 8 hextets. Returns undefined if malformed. */
function expandIPv6(address: string): number[] | undefined {
  let addr = address;
  const zone = addr.indexOf('%');
  if (zone !== -1) addr = addr.slice(0, zone);

  // Embedded IPv4 tail, e.g. ::ffff:1.2.3.4
  const lastColon = addr.lastIndexOf(':');
  const tail = addr.slice(lastColon + 1);
  if (isIPv4(tail)) {
    const [a, b, c, d] = tail.split('.').map(Number);
    addr = `${addr.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return undefined;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 && missing !== 0) return undefined;
  if (missing < 0) return undefined;

  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  const nums = groups.map((g) => parseInt(g, 16));
  return nums.length === 8 && nums.every((n) => n >= 0 && n <= 0xffff) ? nums : undefined;
}

/**
 * Turns a client address into a rate limit identifier. IPv4-mapped IPv6 is
 * reduced to plain IPv4, and other IPv6 addresses are masked to `subnet` bits
 * so a client cannot get fresh counters by rotating addresses in its prefix.
 */
export function normalizeIp(address: string, subnet = 64): string {
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return address;

  const groups = expandIPv6(address);
  if (!groups) return address;

  const isMapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (isMapped) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.');
  }

  const masked = groups.map((g, i) => {
    const bitsBefore = i * 16;
    if (subnet >= bitsBefore + 16) return g;
    if (subnet <= bitsBefore) return 0;
    const keep = subnet - bitsBefore;
    return g & (0xffff << (16 - keep)) & 0xffff;
  });
  return `${masked.map((g) => g.toString(16)).join(':')}/${subnet}`;
}
