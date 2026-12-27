const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Bounds the memory used by one isolate. */
const MAX_TRACKED_CLIENTS = 10_000;

export interface RateLimits {
  perMinute: number;
  perDay: number;
}

export type RateLimitResult =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Sliding-window limiter in the memory of one isolate. Cloudflare runs many isolates and
 * restarts them at will, so this is a speed bump per location and not a global quota.
 */
export function createRateLimiter() {
  /** Times of the accepted requests of each client, oldest first. */
  const clients = new Map<string, number[]>();

  return function check(key: string, limits: RateLimits, now: number): RateLimitResult {
    const recent = (clients.get(key) ?? []).filter((time) => now - time < DAY_MS);
    const lastMinute = recent.filter((time) => now - time < MINUTE_MS);

    let retryAt = 0;
    if (lastMinute.length >= limits.perMinute) {
      retryAt = lastMinute[lastMinute.length - limits.perMinute]! + MINUTE_MS;
    }
    if (recent.length >= limits.perDay) {
      retryAt = Math.max(retryAt, recent[recent.length - limits.perDay]! + DAY_MS);
    }
    if (retryAt > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((retryAt - now) / 1000),
      };
    }

    // Deleting first moves the client to the end, so the Map stays ordered by last use.
    clients.delete(key);
    clients.set(key, [...recent, now]);
    if (clients.size > MAX_TRACKED_CLIENTS) {
      clients.delete(clients.keys().next().value!);
    }
    return { allowed: true };
  };
}

/** One IPv6 customer usually controls a whole /64, so those addresses share a limit. */
export function clientKey(ip: string | null): string {
  if (!ip) return "unknown";
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length);
  return [...start, ...Array<string>(zeros).fill("0"), ...end].slice(0, 4).join(":");
}
