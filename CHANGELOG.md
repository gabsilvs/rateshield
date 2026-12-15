# Changelog

## 2.0.0

### Security

- The guard is now registered as a global `APP_GUARD` by `forRoot`. In 1.x the module never provided or registered `RateShieldGuard`, so `@RateLimit` had no effect.
- The memory store no longer grows without limit. Expired entries are swept on a timer and the store holds at most `memory.maxKeys` clients (default 100 000), evicting the least recently used.
- IPv6 clients are grouped by /64 (`ipv6Subnet`) so rotating addresses inside one prefix does not reset the counter. IPv4-mapped addresses are unwrapped.
- A missing `req.ip` falls back to the socket address and then to one shared bucket, instead of the key `RULE:undefined`.
- A `@RateLimit` naming a rule that does not exist now fails the request (`onUnknownRule: 'throw'`) instead of silently allowing it.
- Options are validated at startup. Zero, negative, `NaN` or string values used to disable the limit.
- The guard counts each request once per rule, so registering it twice (global plus `@UseGuards`) does not halve the limit.
- The memory store evicts in constant time when full; it never sweeps the whole map on the request path.
- Store keys are length-prefixed so rule and identifier cannot collide.
- README documents `trust proxy` and the risk of trusting `X-Forwarded-For`.

### Added

- `getIdentifier` to limit by user id or anything else.
- `@RateLimit` on controller classes, and `@SkipRateLimit()`.
- `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` and `Retry-After` headers.
- `forRootAsync`, custom stores through `store`, `RateShieldService.consume()` and `reset()`.
- `windowSeconds` and `blockSeconds`. `windowMs` and `blockDurationMs` keep working as seconds.
- NestJS 11 support, Fastify support, tests and CI.

### Changed

- When a block ends, the next request starts a new window. Before, a block shorter than the window was immediately re-applied.
- `RateShieldService.check()` returns a Promise.
- `RateLimitStore` is now `consume(key, rule, now)`.

## 1.0.2

- First published version.
