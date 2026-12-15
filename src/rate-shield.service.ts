import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import type { ConsumeResult, RateLimitStore } from './interfaces';
import { RATE_SHIELD_OPTIONS, RATE_SHIELD_STORE, ResolvedOptions } from './options';

export class UnknownRateLimitRuleError extends Error {
  constructor(rule: string) {
    super(`RateShield: @RateLimit('${rule}') has no matching rule in RateShieldModule.forRoot`);
    this.name = 'UnknownRateLimitRuleError';
  }
}

@Injectable()
export class RateShieldService implements OnModuleDestroy {
  constructor(
    @Inject(RATE_SHIELD_OPTIONS) private readonly options: ResolvedOptions,
    @Inject(RATE_SHIELD_STORE) private readonly store: RateLimitStore,
  ) {}

  /**
   * Counts one hit for `identifier` under `rule`. Returns `undefined` when the
   * rule does not exist and `onUnknownRule` is `'allow'`.
   */
  async consume(rule: string, identifier: string): Promise<(ConsumeResult & { limit: number }) | undefined> {
    const normalized = this.options.normalizedRules.get(rule);
    if (!normalized) {
      if (this.options.onUnknownRule === 'allow') return undefined;
      throw new UnknownRateLimitRuleError(rule);
    }
    const result = await this.store.consume(RateShieldService.key(rule, identifier), normalized, Date.now());
    return { ...result, limit: normalized.maxRequests };
  }

  /** 1.x API. Prefer `consume`, which also returns remaining and reset time. */
  async check(rule: string, identifier: string): Promise<boolean> {
    const result = await this.consume(rule, identifier);
    return result ? result.allowed : true;
  }

  /** Clears the counter, e.g. after a successful login. */
  async reset(rule: string, identifier: string): Promise<void> {
    await this.store.reset?.(RateShieldService.key(rule, identifier));
  }

  async onModuleDestroy(): Promise<void> {
    await this.store.close?.();
  }

  /** Length prefix keeps `A` + `B:C` and `A:B` + `C` apart. */
  static key(rule: string, identifier: string): string {
    return `${rule.length}:${rule}:${identifier}`;
  }
}
