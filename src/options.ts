import type { NormalizedRule, RateLimitRule, RateShieldOptions } from './interfaces';

export const RATE_SHIELD_OPTIONS = Symbol('RATE_SHIELD_OPTIONS');
export const RATE_SHIELD_STORE = Symbol('RATE_SHIELD_STORE');

export interface ResolvedOptions extends RateShieldOptions {
  normalizedRules: Map<string, NormalizedRule>;
}

function seconds(value: unknown, field: string, rule: string, min: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    throw new Error(
      `RateShield: rule "${rule}" has invalid ${field} (${String(value)}); expected a number >= ${min}`,
    );
  }
  return value;
}

export function normalizeRule(name: string, rule: RateLimitRule): NormalizedRule {
  if (!rule || typeof rule !== 'object') {
    throw new Error(`RateShield: rule "${name}" must be an object`);
  }
  if (!Number.isInteger(rule.maxRequests) || rule.maxRequests < 1) {
    throw new Error(`RateShield: rule "${name}" needs maxRequests as a positive integer`);
  }
  const window = seconds(rule.windowSeconds ?? rule.windowMs, 'windowSeconds', name, Number.MIN_VALUE);
  const block = seconds(rule.blockSeconds ?? rule.blockDurationMs ?? 0, 'blockSeconds', name, 0);
  return {
    maxRequests: rule.maxRequests,
    windowMs: Math.round(window * 1000),
    blockMs: Math.round(block * 1000),
  };
}

export function resolveOptions(options: RateShieldOptions): ResolvedOptions {
  if (!options || typeof options !== 'object') {
    throw new Error('RateShield: options are required');
  }
  if (options.storage !== undefined && options.storage !== 'memory') {
    throw new Error(`RateShield: unknown storage "${String(options.storage)}"; pass a custom store instead`);
  }
  if (!options.rules || typeof options.rules !== 'object') {
    throw new Error('RateShield: options.rules is required');
  }
  const subnet = options.ipv6Subnet ?? 64;
  if (!Number.isInteger(subnet) || subnet < 1 || subnet > 128) {
    throw new Error('RateShield: ipv6Subnet must be an integer between 1 and 128');
  }

  const normalizedRules = new Map<string, NormalizedRule>();
  for (const name of Object.keys(options.rules)) {
    normalizedRules.set(name, normalizeRule(name, options.rules[name]));
  }
  if (normalizedRules.size === 0) {
    throw new Error('RateShield: define at least one rule');
  }

  return { ...options, ipv6Subnet: subnet, normalizedRules };
}
