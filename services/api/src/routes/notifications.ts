import { Hono } from "hono";
import type { AppBindings, Env } from "../env.js";
import { ApiError } from "../lib/errors.js";
import { createNotification, getSupabaseAdmin } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";

export const notificationRoutes = new Hono<AppBindings>();
notificationRoutes.use("*", requireAuth);

/**
 * GET /api/notifications
 */
notificationRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const unreadOnly = c.req.query("unread") === "true";
  const supabase = getSupabaseAdmin(c.env);

  let query = supabase
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (unreadOnly) {
    query = query.eq("is_read", false);
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError(500, "NOTIFICATIONS_FETCH_FAILED", "Failed to load notifications");
  }

  return c.json({ notifications: data ?? [] });
});

/**
 * PATCH /api/notifications/:id/read
 */
notificationRoutes.patch("/:id/read", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  const supabase = getSupabaseAdmin(c.env);

  await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("id", id)
    .eq("user_id", userId);

  return c.json({ ok: true });
});

/**
 * POST /api/notifications/read-all
 */
notificationRoutes.post("/read-all", async (c) => {
  const userId = c.get("userId");
  const supabase = getSupabaseAdmin(c.env);

  await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", userId)
    .eq("is_read", false);

  return c.json({ ok: true });
});

/**
 * Scheduled Cloudflare Worker job: notifies assignees of overdue tasks and deadlines within 24 hours.
 */
export async function scanDeadlinesAndNotify(env: Env): Promise<{ checked: number }> {
  const supabase = getSupabaseAdmin(env);
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  const { data: tasks } = await supabase
    .from("tasks")
    .select("id, workspace_id, title, assignee_id, due_date")
    .neq("status", "done")
    .not("assignee_id", "is", null)
    .not("due_date", "is", null)
    .lte("due_date", in24h);

  let notified = 0;
  for (const task of tasks ?? []) {
    const isOverdue = new Date(task.due_date as string).getTime() < now.getTime();
    const type = isOverdue ? "task_overdue" : "deadline_approaching";

    // Avoid duplicate notifications within the last 12 hours for the same task/type
    const twelveHoursAgo = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString();
    const { data: recent } = await supabase
      .from("notifications")
      .select("id")
      .eq("user_id", task.assignee_id)
      .eq("link_entity_id", task.id)
      .eq("type", type)
      .gte("created_at", twelveHoursAgo)
      .limit(1);

    if (!recent || recent.length === 0) {
      await createNotification(supabase, {
        userId: task.assignee_id as string,
        workspaceId: task.workspace_id as string,
        type,
        title: isOverdue ? `Overdue task: ${task.title}` : `Deadline approaching: ${task.title}`,
        body: isOverdue
          ? `Task "${task.title}" has passed its due date.`
          : `Task "${task.title}" is due within 24 hours.`,
        linkEntityType: "task",
        linkEntityId: task.id as string,
      });
      notified++;
    }
  }

  return { checked: notified };
}
