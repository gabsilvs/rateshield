import type { ExecutionContext } from '@nestjs/common';

/**
 * A rate limit rule, as passed to `RateShieldModule.forRoot`.
 *
 * Durations are in seconds. `windowMs` and `blockDurationMs` are accepted for
 * compatibility with 1.x, where they were also seconds despite the name.
 */
export interface RateLimitRule {
  /** Requests allowed per window. Must be a positive integer. */
  maxRequests: number;
  /** Window length in seconds. */
  windowSeconds?: number;
  /**
   * How long the identifier stays blocked after going over the limit, in
   * seconds. Defaults to 0, which blocks until the current window ends.
   */
  blockSeconds?: number;
  /** @deprecated Use `windowSeconds`. Value is in seconds. */
  windowMs?: number;
  /** @deprecated Use `blockSeconds`. Value is in seconds. */
  blockDurationMs?: number;
}

/** @deprecated Renamed to `RateLimitRule`. */
export type RateShieldRules = RateLimitRule;

/** A rule after validation, with durations in milliseconds. */
export interface NormalizedRule {
  maxRequests: number;
  windowMs: number;
  blockMs: number;
}

export interface ConsumeResult {
  allowed: boolean;
  /** Requests left in the current window (0 when blocked). */
  remaining: number;
  /** Epoch ms when the counter resets or the block ends, whichever is later. */
  resetAt: number;
}

/**
 * Storage backend. `consume` must count the hit and decide in one step so a
 * shared store (Redis, a database) can do it atomically.
 */
export interface RateLimitStore {
  consume(
    key: string,
    rule: NormalizedRule,
    now: number,
  ): ConsumeResult | Promise<ConsumeResult>;
  /** Optional: remove a key, e.g. after a successful login. */
  reset?(key: string): void | Promise<void>;
  /** Optional: release timers or connections on shutdown. */
  close?(): void | Promise<void>;
}

export type IdentifierResolver = (
  context: ExecutionContext,
) => string | undefined | Promise<string | undefined>;

export interface MemoryStoreOptions {
  /**
   * Upper bound on tracked keys. When full, expired keys are dropped first,
   * then the least recently used. Default 100 000.
   */
  maxKeys?: number;
  /** How often expired keys are swept, in seconds. Default 60. */
  cleanupIntervalSeconds?: number;
}

export interface RateShieldOptions {
  rules: Record<string, RateLimitRule>;
  /** Kept for 1.x compatibility. Only `'memory'` exists; use `store` for others. */
  storage?: 'memory';
  /** Custom store. When set, `storage` and `memory` are ignored. */
  store?: RateLimitStore;
  memory?: MemoryStoreOptions;
  /**
   * Register the guard as a global `APP_GUARD`. Default `true`. Set to
   * `false` to apply `RateShieldGuard` yourself with `@UseGuards`.
   */
  global?: boolean;
  /**
   * Who is being limited. Defaults to the client IP (`req.ip`, falling back to
   * the socket address). Behind a proxy, configure Express `trust proxy`
   * with the exact number of hops, or return your own value here, such as a
   * user id from the JWT.
   */
  getIdentifier?: IdentifierResolver;
  /**
   * IPv6 prefix length used to group addresses, so one client cannot dodge
   * the limit by rotating through its /64. Default 64. Use 128 to disable.
   */
  ipv6Subnet?: number;
  /**
   * What happens when `@RateLimit('X')` names a rule that is not configured.
   * `'throw'` (default) fails the request with a 500 so the typo is noticed.
   * `'allow'` lets it through, which was the 1.x behaviour.
   */
  onUnknownRule?: 'throw' | 'allow';
  /** Send `RateLimit-*` and `Retry-After` headers. Default `true`. */
  headers?: boolean;
  /** Response message for 429s. */
  message?: string;
}

export interface RateShieldAsyncOptions {
  imports?: any[];
  inject?: any[];
  useFactory: (...args: any[]) => RateShieldOptions | Promise<RateShieldOptions>;
  global?: boolean;
}
