import { DynamicModule, Module, Provider } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { RateLimitStore, RateShieldAsyncOptions, RateShieldOptions } from './interfaces';
import { MemoryStore } from './memory.store';
import { RATE_SHIELD_OPTIONS, RATE_SHIELD_STORE, ResolvedOptions, resolveOptions } from './options';
import { RateShieldGuard } from './rate-shield.guard';
import { RateShieldService } from './rate-shield.service';

const storeProvider: Provider = {
  provide: RATE_SHIELD_STORE,
  useFactory: (options: ResolvedOptions): RateLimitStore => options.store ?? new MemoryStore(options.memory),
  inject: [RATE_SHIELD_OPTIONS],
};

function providers(globalGuard: boolean): Provider[] {
  const list: Provider[] = [storeProvider, RateShieldService, RateShieldGuard];
  if (globalGuard) list.push({ provide: APP_GUARD, useExisting: RateShieldGuard });
  return list;
}

@Module({})
export class RateShieldModule {
  static forRoot(options: RateShieldOptions): DynamicModule {
    const resolved = resolveOptions(options);
    return {
      module: RateShieldModule,
      global: true,
      providers: [{ provide: RATE_SHIELD_OPTIONS, useValue: resolved }, ...providers(resolved.global !== false)],
      exports: [RateShieldService, RateShieldGuard, RATE_SHIELD_OPTIONS],
    };
  }

  /**
   * Same as `forRoot`, with options from a factory (e.g. ConfigService).
   * `global` must be given here because providers are fixed before the factory runs.
   */
  static forRootAsync(options: RateShieldAsyncOptions): DynamicModule {
    return {
      module: RateShieldModule,
      global: true,
      imports: options.imports ?? [],
      providers: [
        {
          provide: RATE_SHIELD_OPTIONS,
          useFactory: async (...args: any[]) => resolveOptions(await options.useFactory(...args)),
          inject: options.inject ?? [],
        },
        ...providers(options.global !== false),
      ],
      exports: [RateShieldService, RateShieldGuard, RATE_SHIELD_OPTIONS],
    };
  }
}
