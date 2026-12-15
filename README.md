# RateShield

[![CI](https://github.com/gabsilvs/rateshield/actions/workflows/ci.yml/badge.svg)](https://github.com/gabsilvs/rateshield/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@yonkidev/rateshield)](https://www.npmjs.com/package/@yonkidev/rateshield)

Rate limiting for NestJS, by action instead of by route. You name the rules once (`LOGIN`, `RESET_PASSWORD`) and mark handlers with `@RateLimit('LOGIN')`.

Works with NestJS 10 and 11 on Express or Fastify.

## Install

```bash
npm install @yonkidev/rateshield
```

> This README describes 2.0.0. Until it is published, npm still serves 1.0.2, which has a different API and does not register the guard; see [Upgrading from 1.x](#upgrading-from-1x).

## Setup

```typescript
import { Module } from '@nestjs/common';
import { RateShieldModule } from '@yonkidev/rateshield';

@Module({
  imports: [
    RateShieldModule.forRoot({
      rules: {
        LOGIN: { maxRequests: 5, windowSeconds: 60, blockSeconds: 300 },
        EDIT_USER: { maxRequests: 10, windowSeconds: 60 },
      },
    }),
  ],
})
export class AppModule {}
```

The module registers its guard globally, so `@RateLimit` works on any controller without `@UseGuards`.

| Field | Meaning |
|---|---|
| `maxRequests` | Requests allowed per window |
| `windowSeconds` | Window length |
| `blockSeconds` | How long the client stays blocked after going over. Optional; without it the block lasts until the window ends |

The options are validated at startup, so a typo like `maxRequests: '5'` stops the app instead of silently turning the limit off.

## Usage

```typescript
import { Controller, Get, Post } from '@nestjs/common';
import { RateLimit, SkipRateLimit } from '@yonkidev/rateshield';

@Controller('auth')
export class AuthController {
  @Post('login')
  @RateLimit('LOGIN')
  login() {}
}

// On a class, the rule covers every handler
@Controller('users')
@RateLimit('EDIT_USER')
export class UsersController {
  @Get('health')
  @SkipRateLimit()
  health() {}
}
```

Over the limit, the request gets a 429:

```json
{ "statusCode": 429, "message": "Too many requests, try again later" }
```

Every limited response carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`, and 429s add `Retry-After`. Turn them off with `headers: false`.

To clear a counter, for example after a successful login, inject the service:

```typescript
constructor(private readonly rateShield: RateShieldService) {}

await this.rateShield.reset('LOGIN', identifier);
```

## Who gets limited

By default the client is identified by `req.ip`. IPv6 addresses are grouped by /64, because one home connection usually controls a whole /64 and could otherwise get a fresh counter per address. Change that with `ipv6Subnet`.

**Behind a proxy or load balancer**, `req.ip` is the proxy's address and every user shares one counter. Tell Express how many proxies to trust:

```typescript
const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.set('trust proxy', 1); // one hop, e.g. a single load balancer
```

Use the exact hop count. `trust proxy: true` makes Express believe whatever `X-Forwarded-For` the client sends, so anyone could pick a new IP per request and skip the limit.

To limit by something else, such as the logged-in user:

```typescript
RateShieldModule.forRoot({
  rules: { ... },
  getIdentifier: (ctx) => ctx.switchToHttp().getRequest().user?.id,
});
```

Nest runs global guards before controller and route guards. If your JWT guard is applied with `@UseGuards(AuthGuard('jwt'))` on the route, `req.user` is still empty when the global RateShield guard runs, and it quietly falls back to the IP. Either register the auth guard globally before `RateShieldModule`, or set `global: false` and put both on the route in order: `@UseGuards(AuthGuard('jwt'), RateShieldGuard)`.

When `getIdentifier` returns nothing, RateShield falls back to the IP. For GraphQL or WebSocket handlers you must provide `getIdentifier`.

## Options

| Option | Default | |
|---|---|---|
| `rules` | required | Rule name to `{ maxRequests, windowSeconds, blockSeconds? }` |
| `global` | `true` | Register the guard as `APP_GUARD`. With `false`, add `@UseGuards(RateShieldGuard)` yourself |
| `getIdentifier` | client IP | `(context) => string \| undefined` |
| `ipv6Subnet` | `64` | Prefix length for grouping IPv6 clients. `128` turns grouping off |
| `onUnknownRule` | `'throw'` | `@RateLimit('X')` with no rule `X` fails the request with a 500. `'allow'` lets it through |
| `headers` | `true` | Send `RateLimit-*` and `Retry-After` |
| `message` | `'Too many requests, try again later'` | Body message for 429 |
| `memory.maxKeys` | `100000` | Cap on tracked clients in the memory store |
| `memory.cleanupIntervalSeconds` | `60` | How often expired entries are removed |
| `store` | memory | A custom `RateLimitStore` |

Options from `ConfigService`:

```typescript
RateShieldModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    rules: { LOGIN: { maxRequests: config.get('LOGIN_MAX'), windowSeconds: 60 } },
  }),
});
```

## Storage

The default store keeps counters in process memory. It removes expired entries on a timer and never holds more than `memory.maxKeys` clients; when full, it drops the least recently seen one. That keeps memory bounded when someone sends requests from many addresses.

With more than one instance, each one counts separately, so the effective limit is multiplied by the number of instances. Use a shared store instead. A store implements one method that counts and decides in a single step, which is what lets a Redis version run it atomically:

```typescript
import { RateLimitStore, NormalizedRule, ConsumeResult } from '@yonkidev/rateshield';

class RedisStore implements RateLimitStore {
  async consume(key: string, rule: NormalizedRule, now: number): Promise<ConsumeResult> {
    // rule.windowMs, rule.blockMs, rule.maxRequests are in ms / count
    // e.g. a Lua script doing INCR + PEXPIRE + block check
  }
  async reset(key: string) {}
  async close() {}
}

RateShieldModule.forRoot({ rules, store: new RedisStore() });
```

## How the limit works

Fixed window. The first request opens a window of `windowSeconds`; requests past `maxRequests` inside it are rejected and start the block. When the block ends, the next request opens a new window.

A fixed window allows up to twice `maxRequests` across a window boundary (the end of one and the start of the next). For login and similar actions, `blockSeconds` covers that gap.

## Upgrading from 1.x

- The guard is now registered for you. In 1.x it was never registered, so `@RateLimit` did nothing unless you added the guard by hand. Check that your limits are what you want before deploying.
- If you already added `RateShieldGuard` yourself, you can keep it; each request is counted once per rule. Removing it is cleaner.
- `windowMs` and `blockDurationMs` still work and are still read as seconds. Prefer `windowSeconds` and `blockSeconds`.
- An unknown rule name now returns 500 instead of passing. Set `onUnknownRule: 'allow'` for the old behaviour.
- `RateShieldService.check()` is now async.
- The store interface changed from `get`/`set`/`delete` to `consume`.

## License

MIT
