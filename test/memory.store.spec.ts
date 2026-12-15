import { MemoryStore } from '../src/memory.store';
import { normalizeRule } from '../src/options';

describe('MemoryStore', () => {
  let store: MemoryStore;
  afterEach(() => store?.close());

  const rule = normalizeRule('T', { maxRequests: 2, windowSeconds: 10, blockSeconds: 30 });

  it('allows up to maxRequests in a window, then blocks', () => {
    store = new MemoryStore();
    expect(store.consume('k', rule, 0)).toEqual({ allowed: true, remaining: 1, resetAt: 10_000 });
    expect(store.consume('k', rule, 1)).toEqual({ allowed: true, remaining: 0, resetAt: 10_000 });
    expect(store.consume('k', rule, 2)).toEqual({ allowed: false, remaining: 0, resetAt: 30_002 });
  });

  it('keeps blocking for the block duration, even after the window ends', () => {
    store = new MemoryStore();
    for (let i = 0; i < 3; i++) store.consume('k', rule, 0);
    expect(store.consume('k', rule, 15_000).allowed).toBe(false);
    expect(store.consume('k', rule, 29_999).allowed).toBe(false);
  });

  it('starts a fresh window once the block ends', () => {
    store = new MemoryStore();
    for (let i = 0; i < 3; i++) store.consume('k', rule, 0);
    expect(store.consume('k', rule, 30_000)).toEqual({ allowed: true, remaining: 1, resetAt: 40_000 });
  });

  it('without blockSeconds, blocks only until the window ends', () => {
    store = new MemoryStore();
    const noBlock = normalizeRule('N', { maxRequests: 1, windowSeconds: 5 });
    store.consume('k', noBlock, 0);
    expect(store.consume('k', noBlock, 1)).toEqual({ allowed: false, remaining: 0, resetAt: 5_000 });
    expect(store.consume('k', noBlock, 5_000).allowed).toBe(true);
  });

  it('tracks keys independently', () => {
    store = new MemoryStore();
    for (let i = 0; i < 3; i++) store.consume('a', rule, 0);
    expect(store.consume('b', rule, 0).allowed).toBe(true);
  });

  it('sweep removes only expired entries', () => {
    store = new MemoryStore();
    store.consume('old', rule, 0);
    store.consume('new', rule, 9_000);
    store.sweep(10_000);
    expect(store.size).toBe(1);
  });

  it('never grows past maxKeys', () => {
    store = new MemoryStore({ maxKeys: 100 });
    for (let i = 0; i < 10_000; i++) store.consume(`ip-${i}`, rule, 0);
    expect(store.size).toBe(100);
  });

  it('stays fast when full of live entries', () => {
    store = new MemoryStore({ maxKeys: 100_000 });
    for (let i = 0; i < 100_000; i++) store.consume(`fill-${i}`, rule, 0);
    const started = Date.now();
    for (let i = 0; i < 10_000; i++) store.consume(`new-${i}`, rule, 1);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(store.size).toBe(100_000);
  });

  it('blocked keys count as recently used', () => {
    store = new MemoryStore({ maxKeys: 2 });
    for (let i = 0; i < 3; i++) store.consume('attacker', rule, 0); // blocked
    store.consume('b', rule, 1);
    store.consume('attacker', rule, 2); // blocked hit refreshes recency
    store.consume('c', rule, 3); // evicts b, not attacker
    expect(store.consume('attacker', rule, 4).allowed).toBe(false);
  });

  it('evicts the least recently used key when full', () => {
    store = new MemoryStore({ maxKeys: 2 });
    store.consume('a', rule, 0);
    store.consume('b', rule, 0);
    store.consume('a', rule, 1); // a is now most recent
    store.consume('c', rule, 2); // evicts b
    expect(store.consume('a', rule, 3).allowed).toBe(false); // a kept its count
  });

  it('reset clears a key', () => {
    store = new MemoryStore();
    for (let i = 0; i < 3; i++) store.consume('k', rule, 0);
    store.reset('k');
    expect(store.consume('k', rule, 1).allowed).toBe(true);
  });

  it('rejects bad options', () => {
    expect(() => new MemoryStore({ maxKeys: 0 })).toThrow();
    expect(() => new MemoryStore({ cleanupIntervalSeconds: -1 })).toThrow();
  });
});
