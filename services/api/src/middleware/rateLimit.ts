import type { MiddlewareHandler } from "hono";
import type { AppBindings } from "../env.js";
import { ApiError } from "../lib/errors.js";

interface RateLimitOptions {
  keyPrefix: string;
  maxRequests: number;
  windowSeconds: number;
}

/**
 * Distributed fixed-window rate limiter backed by Cloudflare KV when configured.
 * Gracefully degrades to a pass-through in local dev without KV bindings.
 */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const kv = c.env.RATE_LIMIT_KV;
    if (!kv) {
      await next();
      return;
    }

    const ip =
      c.req.header("CF-Connecting-IP") ??
      c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ??
      "unknown";
    const bucket = Math.floor(Date.now() / (options.windowSeconds * 1000));
    const key = `rl:${options.keyPrefix}:${ip}:${bucket}`;

    const raw = await kv.get(key);
    const current = raw ? Number.parseInt(raw, 10) : 0;

    if (current >= options.maxRequests) {
      c.header("Retry-After", String(options.windowSeconds));
      throw new ApiError(429, "RATE_LIMITED", "Too many requests, please retry later");
    }

    c.executionCtx.waitUntil(
      kv.put(key, String(current + 1), { expirationTtl: options.windowSeconds * 2 })
    );

    await next();
  };
}
