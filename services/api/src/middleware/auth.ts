import type { MiddlewareHandler } from "hono";
import type { AppBindings } from "../env.js";
import { verifyJwt } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";

/**
 * Authenticates incoming requests via signed Bearer JWT.
 * Never trusts client-provided user IDs or role headers.
 */
export const requireAuth: MiddlewareHandler<AppBindings> = async (c, next) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new ApiError(401, "UNAUTHORIZED", "Missing or invalid Authorization header");
  }

  const token = authHeader.slice("Bearer ".length).trim();
  const payload = await verifyJwt(token, c.env.SESSION_JWT_SECRET);
  if (!payload || payload.type !== "session") {
    throw new ApiError(401, "INVALID_TOKEN", "Session token is invalid or expired");
  }

  c.set("userId", payload.sub);
  await next();
};
