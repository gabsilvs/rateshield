import { normalizeIp } from '../src/ip';
import { normalizeRule, resolveOptions } from '../src/options';
import { RateShieldService } from '../src/rate-shield.service';

describe('options', () => {
  it('converts seconds to ms and accepts 1.x field names', () => {
    expect(normalizeRule('A', { maxRequests: 5, windowSeconds: 60, blockSeconds: 300 })).toEqual({
      maxRequests: 5,
      windowMs: 60_000,
      blockMs: 300_000,
    });
    expect(normalizeRule('B', { maxRequests: 5, windowMs: 60, blockDurationMs: 300 })).toEqual({
      maxRequests: 5,
      windowMs: 60_000,
      blockMs: 300_000,
    });
  });

  it.each([
    [{ maxRequests: 0, windowSeconds: 1 }],
    [{ maxRequests: 1.5, windowSeconds: 1 }],
    [{ maxRequests: 1 }],
    [{ maxRequests: 1, windowSeconds: 0 }],
    [{ maxRequests: 1, windowSeconds: NaN }],
    [{ maxRequests: 1, windowSeconds: 1, blockSeconds: -1 }],
    [{ maxRequests: '5', windowSeconds: 1 }],
  ])('rejects invalid rule %j', (rule) => {
    expect(() => normalizeRule('X', rule as any)).toThrow(/RateShield/);
  });

  it('rejects empty rules, unknown storage and bad ipv6Subnet', () => {
    expect(() => resolveOptions({ rules: {} })).toThrow();
    expect(() => resolveOptions({ rules: { A: { maxRequests: 1, windowSeconds: 1 } }, storage: 'redis' as any })).toThrow();
    expect(() => resolveOptions({ rules: { A: { maxRequests: 1, windowSeconds: 1 } }, ipv6Subnet: 0 })).toThrow();
  });

  it('builds unambiguous store keys', () => {
    expect(RateShieldService.key('A', 'B:C')).not.toBe(RateShieldService.key('A:B', 'C'));
  });
});

describe('normalizeIp', () => {
  it('leaves IPv4 alone', () => {
    expect(normalizeIp('203.0.113.7')).toBe('203.0.113.7');
  });

  it('unwraps IPv4-mapped IPv6', () => {
    expect(normalizeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIp('::ffff:cb00:7107')).toBe('203.0.113.7');
  });

  it('groups IPv6 addresses by /64', () => {
    const a = normalizeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    const b = normalizeIp('2001:db8:1:2::1');
    const c = normalizeIp('2001:db8:1:3::1');
    expect(a).toBe('2001:db8:1:2:0:0:0:0/64');
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it('supports other prefix lengths', () => {
    expect(normalizeIp('2001:db8:abcd:1234::1', 48)).toBe('2001:db8:abcd:0:0:0:0:0/48');
    expect(normalizeIp('2001:db8::ff', 128)).toBe('2001:db8:0:0:0:0:0:ff/128');
    expect(normalizeIp('2001:db8:ffff::', 36)).toBe('2001:db8:f000:0:0:0:0:0/36');
  });

  it('returns non-IP strings unchanged', () => {
    expect(normalizeIp('not-an-ip')).toBe('not-an-ip');
  });
});
