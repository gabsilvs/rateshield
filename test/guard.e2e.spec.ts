import 'reflect-metadata';
import { Controller, Get, INestApplication, Post, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  RateLimit,
  RateShieldGuard,
  RateShieldModule,
  RateShieldOptions,
  RateShieldService,
  SkipRateLimit,
} from '../src';

@Controller('auth')
class AuthController {
  @Post('login')
  @RateLimit('LOGIN')
  login() {
    return 'ok';
  }

  @Get('typo')
  @RateLimit('LOGNI')
  typo() {
    return 'ok';
  }

  @Get('open')
  open() {
    return 'ok';
  }
}

@Controller('users')
@RateLimit('USERS')
class UsersController {
  @Get()
  list() {
    return [];
  }

  @Get('health')
  @SkipRateLimit()
  health() {
    return 'up';
  }
}

@Controller('manual')
class ManualController {
  @Get()
  @UseGuards(RateShieldGuard)
  @RateLimit('LOGIN')
  get() {
    return 'ok';
  }
}

const rules = {
  LOGIN: { maxRequests: 2, windowSeconds: 60, blockSeconds: 300 },
  USERS: { maxRequests: 3, windowSeconds: 60 },
};

async function makeApp(options: Partial<RateShieldOptions> = {}, controllers: any[] = [AuthController, UsersController]) {
  const moduleRef = await Test.createTestingModule({
    imports: [RateShieldModule.forRoot({ rules, ...options })],
    controllers,
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return app;
}

describe('RateShieldGuard (e2e)', () => {
  let app: INestApplication;
  afterEach(async () => app?.close());

  it('is applied globally without @UseGuards and returns 429 with headers', async () => {
    app = await makeApp();
    const server = app.getHttpServer();

    const first = await request(server).post('/auth/login').expect(201);
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(first.headers['ratelimit-remaining']).toBe('1');

    await request(server).post('/auth/login').expect(201);
    const blocked = await request(server).post('/auth/login').expect(429);
    expect(blocked.body.message).toBe('Too many requests, try again later');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(290);
  });

  it('leaves routes without @RateLimit alone', async () => {
    app = await makeApp();
    for (let i = 0; i < 10; i++) await request(app.getHttpServer()).get('/auth/open').expect(200);
  });

  it('fails closed on an unknown rule name by default', async () => {
    app = await makeApp();
    await request(app.getHttpServer()).get('/auth/typo').expect(500);
  });

  it('can allow unknown rules when asked', async () => {
    app = await makeApp({ onUnknownRule: 'allow' });
    await request(app.getHttpServer()).get('/auth/typo').expect(200);
  });

  it('honours class-level @RateLimit and @SkipRateLimit', async () => {
    app = await makeApp();
    const server = app.getHttpServer();
    for (let i = 0; i < 3; i++) await request(server).get('/users').expect(200);
    await request(server).get('/users').expect(429);
    for (let i = 0; i < 5; i++) await request(server).get('/users/health').expect(200);
  });

  it('keeps separate counters per rule for the same client', async () => {
    app = await makeApp();
    const server = app.getHttpServer();
    for (let i = 0; i < 3; i++) await request(server).post('/auth/login');
    await request(server).get('/users').expect(200);
  });

  it('uses getIdentifier when provided', async () => {
    app = await makeApp({
      getIdentifier: (ctx) => ctx.switchToHttp().getRequest().headers['x-user-id'],
    });
    const server = app.getHttpServer();
    for (let i = 0; i < 2; i++) await request(server).post('/auth/login').set('x-user-id', 'alice').expect(201);
    await request(server).post('/auth/login').set('x-user-id', 'alice').expect(429);
    await request(server).post('/auth/login').set('x-user-id', 'bob').expect(201);
  });

  it('ignores X-Forwarded-For unless the app trusts the proxy', async () => {
    app = await makeApp();
    const server = app.getHttpServer();
    for (let i = 0; i < 2; i++) await request(server).post('/auth/login').set('X-Forwarded-For', `10.0.0.${i}`);
    await request(server).post('/auth/login').set('X-Forwarded-For', '10.0.0.99').expect(429);
  });

  it('can be applied per route with global: false', async () => {
    app = await makeApp({ global: false }, [AuthController, ManualController]);
    const server = app.getHttpServer();
    for (let i = 0; i < 5; i++) await request(server).post('/auth/login').expect(201);
    for (let i = 0; i < 2; i++) await request(server).get('/manual').expect(200);
    await request(server).get('/manual').expect(429);
  });

  it('counts once when the guard is also added with @UseGuards', async () => {
    app = await makeApp({}, [ManualController]);
    const server = app.getHttpServer();
    for (let i = 0; i < 2; i++) await request(server).get('/manual').expect(200);
    await request(server).get('/manual').expect(429);
  });

  it('exposes reset() to clear a counter', async () => {
    app = await makeApp();
    const server = app.getHttpServer();
    for (let i = 0; i < 3; i++) await request(server).post('/auth/login');
    await app.get(RateShieldService).reset('LOGIN', '127.0.0.1');
    await request(server).post('/auth/login').expect(201);
  });

  it('supports forRootAsync and a custom store', async () => {
    const calls: string[] = [];
    const moduleRef = await Test.createTestingModule({
      imports: [
        RateShieldModule.forRootAsync({
          useFactory: async () => ({
            rules,
            store: {
              consume: async (key: string) => {
                calls.push(key);
                return { allowed: false, remaining: 0, resetAt: Date.now() + 1000 };
              },
            },
          }),
        }),
      ],
      controllers: [AuthController],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    await request(app.getHttpServer()).post('/auth/login').expect(429);
    expect(calls).toEqual(['5:LOGIN:127.0.0.1']);
  });
});

describe('RateShieldGuard with a Fastify-style reply', () => {
  it('uses reply.header() when setHeader is missing', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RateShieldModule.forRoot({ rules })],
    }).compile();
    const guard = moduleRef.get(RateShieldGuard);
    const headers: Record<string, string> = {};
    const reply = { header: (k: string, v: string) => (headers[k] = v) };
    const ctx: any = {
      getType: () => 'http',
      getHandler: () => AuthController.prototype.login,
      getClass: () => AuthController,
      switchToHttp: () => ({ getRequest: () => (ctx.req ??= { ip: '::ffff:198.51.100.4' }), getResponse: () => reply }),
    };
    const fresh = () => ((ctx.req = undefined), ctx);
    await expect(guard.canActivate(fresh())).resolves.toBe(true);
    expect(headers['RateLimit-Remaining']).toBe('1');
    await guard.canActivate(fresh());
    await expect(guard.canActivate(fresh())).rejects.toMatchObject({ status: 429 });
    expect(headers['Retry-After']).toBeDefined();
    await moduleRef.close();
  });

  it('requires getIdentifier outside HTTP', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RateShieldModule.forRoot({ rules })],
    }).compile();
    const guard = moduleRef.get(RateShieldGuard);
    const ctx: any = {
      getType: () => 'ws',
      getHandler: () => AuthController.prototype.login,
      getClass: () => AuthController,
    };
    await expect(guard.canActivate(ctx)).rejects.toThrow(/getIdentifier/);
    await moduleRef.close();
  });
});
