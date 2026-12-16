import type { MiddlewareHandler } from "hono";
import type { AppBindings } from "../env.js";

export const corsMiddleware: MiddlewareHandler<AppBindings> = async (c, next) => {
  const origin = c.req.header("Origin");
  const allowedList = (
    c.env.ALLOWED_ORIGINS ??
    "http://localhost:1420,http://127.0.0.1:1420,tauri://localhost,http://tauri.localhost"
  )
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  const isAllowed = origin ? allowedList.includes(origin) : false;

  if (c.req.method === "OPTIONS") {
    const headers = new Headers();
    if (isAllowed && origin) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Vary", "Origin");
    }
    headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Request-Id");
    headers.set("Access-Control-Max-Age", "86400");
    return new Response(null, { status: 204, headers });
  }

  await next();

  if (isAllowed && origin) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin");
  }
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
};
