import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

const RELEASE = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

/**
 * Minimal Redis mutex. Dedupe + create for one location bucket must be
 * serialised, otherwise two workers handling a burst could both see "no open
 * ticket" and both create one.
 */
export class RedisLock {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  async acquire(
    key: string,
    { ttlMs = 30_000, waitMs = 20_000 } = {},
  ): Promise<string> {
    const token = randomUUID();
    const deadline = Date.now() + waitMs;
    const k = `${this.prefix}:lock:${key}`;
    while (Date.now() < deadline) {
      if (await this.redis.set(k, token, 'PX', ttlMs, 'NX')) return token;
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 100));
    }
    throw new Error(`lock timeout: ${key}`);
  }

  async release(key: string, token: string): Promise<void> {
    await this.redis.eval(RELEASE, 1, `${this.prefix}:lock:${key}`, token);
  }
}
