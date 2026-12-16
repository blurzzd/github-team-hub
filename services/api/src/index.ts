import { Hono } from "hono";
import type { AppBindings, Env } from "./env.js";
import { jsonError } from "./lib/errors.js";
import { corsMiddleware } from "./middleware/cors.js";
import { authRoutes } from "./routes/auth.js";
import { githubRoutes } from "./routes/github.js";
import { notificationRoutes, scanDeadlinesAndNotify } from "./routes/notifications.js";
import { projectRoutes } from "./routes/projects.js";
import { taskRoutes } from "./routes/tasks.js";
import { webhookRoutes } from "./routes/webhooks.js";
import { workspaceRoutes } from "./routes/workspaces.js";

export function createApp() {
  const app = new Hono<AppBindings>();

  app.use("*", corsMiddleware);

  // Structured request tracing middleware
  app.use("*", async (c, next) => {
    const requestId = c.req.header("X-Request-Id") ?? crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);
    const start = Date.now();
    await next();
    console.log(
      JSON.stringify({
        level: "info",
        request_id: requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        duration_ms: Date.now() - start,
      })
    );
  });

  app.get("/api/health", (c) =>
    c.json({
      status: "ok",
      service: "github-team-hub-api",
      timestamp: new Date().toISOString(),
    })
  );

  app.route("/api/auth", authRoutes);
  app.route("/api/github", githubRoutes);
  app.route("/api/workspaces", workspaceRoutes);
  app.route("/api/projects", projectRoutes);
  app.route("/api/tasks", taskRoutes);
  app.route("/api/notifications", notificationRoutes);
  app.route("/api/webhooks", webhookRoutes);

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: `Route ${c.req.method} ${c.req.path} not found`,
        },
      },
      404
    )
  );

  app.onError((err, c) => jsonError(c, err));

  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      scanDeadlinesAndNotify(env).catch((err) => {
        console.error(
          JSON.stringify({
            level: "error",
            event: "scheduled_deadline_scan_failed",
            message: err instanceof Error ? err.message : String(err),
          })
        );
      })
    );
  },
};
