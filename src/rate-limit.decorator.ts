import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_KEY = 'rateshield:rule';
export const SKIP_RATE_LIMIT_KEY = 'rateshield:skip';

/**
 * Applies the named rule from `RateShieldModule.forRoot({ rules })`.
 * Works on a handler or on a controller class; the handler wins.
 *
 * @example
 * @RateLimit('LOGIN')
 */
export const RateLimit = (rule: string) => {
  if (typeof rule !== 'string' || rule.length === 0) {
    throw new Error('RateShield: @RateLimit() needs a rule name');
  }
  return SetMetadata(RATE_LIMIT_KEY, rule);
};

/** Turns off a class-level `@RateLimit` for one handler. */
export const SkipRateLimit = () => SetMetadata(SKIP_RATE_LIMIT_KEY, true);
