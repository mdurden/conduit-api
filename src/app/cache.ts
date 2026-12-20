import Redis from 'ioredis';

/**
 * Optional read-through cache backed by ElastiCache (Redis/Valkey).
 *
 * The cache is fail-open: if REDIS_URL is unset or Redis is unavailable,
 * callers fall through to the database. A cache outage degrades latency,
 * never correctness or availability.
 */

let client: Redis | null = null;

const getClient = (): Redis | null => {
  if (!process.env.REDIS_URL) {
    return null;
  }
  if (!client) {
    client = new Redis(process.env.REDIS_URL, {
      // Fail fast instead of queueing commands while disconnected.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      lazyConnect: false,
    });
    client.on('error', (err) => {
      process.stdout.write(
        `${JSON.stringify({ ts: new Date().toISOString(), level: 'warn', msg: 'redis error', error: err.message })}\n`,
      );
    });
  }
  return client;
};

export const cached = async <T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> => {
  const redis = getClient();
  if (redis) {
    try {
      const hit = await redis.get(key);
      if (hit !== null) {
        return JSON.parse(hit) as T;
      }
    } catch {
      // fall through to the database
    }
  }

  const value = await load();

  if (redis) {
    redis.set(key, JSON.stringify(value), 'EX', ttlSeconds).catch(() => undefined);
  }
  return value;
};

export const closeCache = async (): Promise<void> => {
  if (client) {
    await client.quit().catch(() => undefined);
    client = null;
  }
};
