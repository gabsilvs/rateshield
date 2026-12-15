import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { normalizeIp } from './ip';
import { RATE_SHIELD_OPTIONS, ResolvedOptions } from './options';
import { RATE_LIMIT_KEY, SKIP_RATE_LIMIT_KEY } from './rate-limit.decorator';
import { RateShieldService } from './rate-shield.service';

const DEFAULT_MESSAGE = 'Too many requests, try again later';
const COUNTED = Symbol.for('rateshield.counted');

@Injectable()
export class RateShieldGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly service: RateShieldService,
    @Inject(RATE_SHIELD_OPTIONS) private readonly options: ResolvedOptions,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_RATE_LIMIT_KEY, targets)) {
      return true;
    }
    const rule = this.reflector.getAllAndOverride<string>(RATE_LIMIT_KEY, targets);
    if (!rule) return true;

    // The guard may be registered twice (global APP_GUARD plus @UseGuards
    // left over from 1.x). Count each request once per rule.
    const req = context.getType() === 'http' ? context.switchToHttp().getRequest() : undefined;
    if (req && typeof req === 'object') {
      const counted: Set<string> = req[COUNTED] ?? (req[COUNTED] = new Set<string>());
      if (counted.has(rule)) return true;
      counted.add(rule);
    }

    const identifier = await this.identify(context);
    const result = await this.service.consume(rule, identifier);
    if (!result) return true;

    const now = Date.now();
    const resetSeconds = Math.max(0, Math.ceil((result.resetAt - now) / 1000));
    if (this.options.headers !== false && context.getType() === 'http') {
      const res = context.switchToHttp().getResponse();
      setHeader(res, 'RateLimit-Limit', String(result.limit));
      setHeader(res, 'RateLimit-Remaining', String(result.remaining));
      setHeader(res, 'RateLimit-Reset', String(resetSeconds));
      if (!result.allowed) setHeader(res, 'Retry-After', String(resetSeconds));
    }

    if (!result.allowed) {
      throw new HttpException(this.options.message ?? DEFAULT_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  private async identify(context: ExecutionContext): Promise<string> {
    if (this.options.getIdentifier) {
      const custom = await this.options.getIdentifier(context);
      if (typeof custom === 'string' && custom.length > 0) return custom;
    }
    if (context.getType() !== 'http') {
      throw new Error(
        `RateShield: cannot identify the client in a "${context.getType()}" context; set getIdentifier`,
      );
    }
    const req = context.switchToHttp().getRequest();
    const ip: unknown = req?.ip ?? req?.socket?.remoteAddress ?? req?.raw?.socket?.remoteAddress;
    // No address means one shared bucket. Strict, but never unlimited.
    if (typeof ip !== 'string' || ip.length === 0) return 'unknown';
    return normalizeIp(ip, this.options.ipv6Subnet);
  }
}

function setHeader(res: any, name: string, value: string): void {
  if (!res || res.headersSent) return;
  if (typeof res.setHeader === 'function') res.setHeader(name, value);
  else if (typeof res.header === 'function') res.header(name, value);
}
