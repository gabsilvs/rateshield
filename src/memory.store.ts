import type {
  ConsumeResult,
  MemoryStoreOptions,
  NormalizedRule,
  RateLimitStore,
} from './interfaces';

interface Entry {
  count: number;
  windowStart: number;
  windowMs: number;
  blockedUntil: number;
}

const DEFAULT_MAX_KEYS = 100_000;
const DEFAULT_CLEANUP_SECONDS = 60;

/**
 * In-process fixed-window store. Fine for a single instance; use a shared
 * store when running more than one replica, or each one keeps its own count.
 */
export class MemoryStore implements RateLimitStore {
  private readonly entries = new Map<string, Entry>();
  private readonly maxKeys: number;
  private timer?: NodeJS.Timeout;

  constructor(options: MemoryStoreOptions = {}) {
    this.maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS;
    if (!Number.isInteger(this.maxKeys) || this.maxKeys < 1) {
      throw new Error('RateShield: memory.maxKeys must be a positive integer');
    }
    const every = options.cleanupIntervalSeconds ?? DEFAULT_CLEANUP_SECONDS;
    if (!(every > 0) || !Number.isFinite(every)) {
      throw new Error('RateShield: memory.cleanupIntervalSeconds must be > 0');
    }
    this.timer = setInterval(() => this.sweep(Date.now()), every * 1000);
    this.timer.unref?.();
  }

  get size(): number {
    return this.entries.size;
  }

  consume(key: string, rule: NormalizedRule, now: number): ConsumeResult {
    let entry = this.entries.get(key);

    if (entry && entry.blockedUntil > now) {
      this.save(key, entry);
      return { allowed: false, remaining: 0, resetAt: entry.blockedUntil };
    }

    const blockEnded = entry !== undefined && entry.blockedUntil > 0;
    if (!entry || blockEnded || now - entry.windowStart >= entry.windowMs) {
      entry = { count: 0, windowStart: now, windowMs: rule.windowMs, blockedUntil: 0 };
    }

    entry.count += 1;
    const windowEnd = entry.windowStart + entry.windowMs;

    if (entry.count > rule.maxRequests) {
      entry.blockedUntil = rule.blockMs > 0 ? now + rule.blockMs : windowEnd;
      this.save(key, entry);
      return { allowed: false, remaining: 0, resetAt: entry.blockedUntil };
    }

    this.save(key, entry);
    return {
      allowed: true,
      remaining: rule.maxRequests - entry.count,
      resetAt: windowEnd,
    };
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.entries.clear();
  }

  /** Drops entries whose window and block are both over. */
  sweep(now: number): void {
    for (const [key, entry] of this.entries) {
      if (MemoryStore.expired(entry, now)) this.entries.delete(key);
    }
  }

  private save(key: string, entry: Entry): void {
    // Re-insert so Map order tracks recency (oldest first). Expired entries
    // are left to the timer; sweeping here would make every new key O(n)
    // once the store is full.
    this.entries.delete(key);
    while (this.entries.size >= this.maxKeys) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
    this.entries.set(key, entry);
  }

  private static expired(entry: Entry, now: number): boolean {
    return now >= entry.windowStart + entry.windowMs && now >= entry.blockedUntil;
  }
}
