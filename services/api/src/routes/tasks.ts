import { TASK_STATUS_META } from "@gth/shared";
import {
  CreateCommentSchema,
  CreateLabelSchema,
  CreateTaskSchema,
  UpdateTaskSchema,
  type TaskStatus,
} from "@gth/types";
import { Hono } from "hono";
import type { AppBindings } from "../env.js";
import { ApiError } from "../lib/errors.js";
import { assertWorkspaceMember, requireWorkspacePermission } from "../lib/permissions.js";
import {
  createNotification,
  getSupabaseAdmin,
  recordActivity,
  recordAuditLog,
} from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";

export const taskRoutes = new Hono<AppBindings>();
taskRoutes.use("*", requireAuth);

const TASK_SELECT = `
  *,
  assignee:profiles!tasks_assignee_id_fkey(*),
  creator:profiles!tasks_creator_id_fkey(*),
  repository:repositories(*),
  task_label_assignments(label:task_labels(*))
`;

function normalizeTaskRow(row: Record<string, unknown>) {
  const assignments = (row.task_label_assignments as Array<{ label: unknown }> | undefined) ?? [];
  const { task_label_assignments: _ignored, ...rest } = row;
  return {
    ...rest,
    labels: assignments.map((a) => a.label).filter(Boolean),
  };
}

/**
 * GET /api/tasks?workspace_id=...&status=...&priority=...&assignee_id=...&creator_id=...&overdue=true&q=...
 */
taskRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.query("workspace_id");
  if (!workspaceId) {
    throw new ApiError(400, "MISSING_WORKSPACE_ID", "workspace_id query parameter is required");
  }

  const supabase = getSupabaseAdmin(c.env);
  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:read");

  let query = supabase
    .from("tasks")
    .select(TASK_SELECT)
    .eq("workspace_id", workspaceId)
    .order("position", { ascending: true })
    .order("updated_at", { ascending: false });

  const status = c.req.query("status");
  if (status) query = query.eq("status", status);

  const priority = c.req.query("priority");
  if (priority) query = query.eq("priority", priority);

  const projectId = c.req.query("project_id");
  if (projectId) query = query.eq("project_id", projectId);

  const repositoryId = c.req.query("repository_id");
  if (repositoryId) query = query.eq("repository_id", repositoryId);

  const assigneeId = c.req.query("assignee_id");
  if (assigneeId === "me") {
    query = query.eq("assignee_id", userId);
  } else if (assigneeId) {
    query = query.eq("assignee_id", assigneeId);
  }

  const creatorId = c.req.query("creator_id");
  if (creatorId === "me") {
    query = query.eq("creator_id", userId);
  } else if (creatorId) {
    query = query.eq("creator_id", creatorId);
  }

  if (c.req.query("overdue") === "true") {
    query = query.neq("status", "done").lt("due_date", new Date().toISOString());
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError(500, "TASKS_FETCH_FAILED", "Failed to load tasks");
  }

  let tasks = (data ?? []).map((row) => normalizeTaskRow(row as Record<string, unknown>));

  const search = c.req.query("q")?.trim().toLowerCase();
  if (search) {
    tasks = tasks.filter((t) => {
      const title = String((t as Record<string, unknown>).title ?? "").toLowerCase();
      const desc = String((t as Record<string, unknown>).description ?? "").toLowerCase();
      return title.includes(search) || desc.includes(search);
    });
  }

  return c.json({ tasks });
});

/**
 * POST /api/tasks
 * Creates a task (or imports/links a GitHub issue, preventing duplicates).
 */
taskRoutes.post("/", async (c) => {
  const userId = c.get("userId");
  const body = CreateTaskSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, body.workspace_id, userId, "tasks:create");

  if (body.assignee_id) {
    await assertWorkspaceMember(supabase, body.workspace_id, body.assignee_id);
  }

  // Prevent accidentally creating duplicate tasks for the same GitHub issue
  if (body.repository_id && body.github_issue_number) {
    const { data: dup } = await supabase
      .from("tasks")
      .select("id")
      .eq("workspace_id", body.workspace_id)
      .eq("repository_id", body.repository_id)
      .eq("github_issue_number", body.github_issue_number)
      .maybeSingle();

    if (dup) {
      throw new ApiError(
        409,
        "DUPLICATE_GITHUB_ISSUE_TASK",
        `A task is already linked to GitHub issue #${body.github_issue_number}`,
        { existing_task_id: dup.id }
      );
    }
  }

  // Compute next Kanban column position
  const { count } = await supabase
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", body.workspace_id)
    .eq("status", body.status);

  const { data: created, error } = await supabase
    .from("tasks")
    .insert({
      workspace_id: body.workspace_id,
      project_id: body.project_id ?? null,
      repository_id: body.repository_id ?? null,
      title: body.title.trim(),
      description: body.description ?? null,
      status: body.status,
      priority: body.priority,
      position: count ?? 0,
      assignee_id: body.assignee_id ?? null,
      creator_id: userId,
      due_date: body.due_date ?? null,
      github_issue_number: body.github_issue_number ?? null,
      github_issue_url: body.github_issue_url ?? null,
    })
    .select(TASK_SELECT)
    .single();

  if (error || !created) {
    throw new ApiError(500, "TASK_CREATE_FAILED", error?.message ?? "Failed to create task");
  }

  if (body.label_ids.length > 0) {
    await supabase.from("task_label_assignments").insert(
      body.label_ids.map((labelId) => ({
        task_id: created.id,
        label_id: labelId,
      }))
    );
  }

  const { data: actor } = await supabase
    .from("profiles")
    .select("display_name, username")
    .eq("id", userId)
    .single();
  const actorName = actor?.display_name || actor?.username || "A teammate";

  await recordActivity(supabase, {
    workspaceId: body.workspace_id,
    actorId: userId,
    eventType: "task_created",
    entityType: "task",
    entityId: created.id,
    summary: `${actorName} created task "${created.title}"`,
    metadata: { status: created.status, priority: created.priority },
  });

  if (body.assignee_id && body.assignee_id !== userId) {
    await createNotification(supabase, {
      userId: body.assignee_id,
      workspaceId: body.workspace_id,
      type: "task_assigned",
      title: "New task assigned to you",
      body: `${actorName} assigned "${created.title}" to you.`,
      linkEntityType: "task",
      linkEntityId: created.id,
    });
  }

  return c.json({ task: normalizeTaskRow(created as Record<string, unknown>) }, 201);
});

/**
 * PATCH /api/tasks/:taskId
 */
taskRoutes.patch("/:taskId", async (c) => {
  const userId = c.get("userId");
  const taskId = c.req.param("taskId");
  const body = UpdateTaskSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  const { data: existing } = await supabase
    .from("tasks")
    .select("*")
    .eq("id", taskId)
    .maybeSingle();

  if (!existing) {
    throw new ApiError(404, "TASK_NOT_FOUND", "Task not found");
  }

  await requireWorkspacePermission(supabase, existing.workspace_id, userId, "tasks:update");

  if (body.assignee_id) {
    await assertWorkspaceMember(supabase, existing.workspace_id, body.assignee_id);
  }

  const { label_ids, ...updateFields } = body;

  const { data: updated, error } = await supabase
    .from("tasks")
    .update(updateFields)
    .eq("id", taskId)
    .select(TASK_SELECT)
    .single();

  if (error || !updated) {
    throw new ApiError(500, "TASK_UPDATE_FAILED", error?.message ?? "Failed to update task");
  }

  if (label_ids !== undefined) {
    await supabase.from("task_label_assignments").delete().eq("task_id", taskId);
    if (label_ids.length > 0) {
      await supabase.from("task_label_assignments").insert(
        label_ids.map((labelId) => ({ task_id: taskId, label_id: labelId }))
      );
    }
  }

  const { data: actor } = await supabase
    .from("profiles")
    .select("display_name, username")
    .eq("id", userId)
    .single();
  const actorName = actor?.display_name || actor?.username || "A teammate";

  // Emit activity & notifications for meaningful state transitions
  if (body.status && body.status !== existing.status) {
    const label = TASK_STATUS_META[body.status as TaskStatus].label;
    await recordActivity(supabase, {
      workspaceId: existing.workspace_id,
      actorId: userId,
      eventType: body.status === "done" ? "task_completed" : "task_status_changed",
      entityType: "task",
      entityId: taskId,
      summary:
        body.status === "done"
          ? `${actorName} completed "${updated.title}"`
          : `${actorName} moved "${updated.title}" to ${label}`,
      metadata: { from: existing.status, to: body.status },
    });
  }

  if (body.assignee_id !== undefined && body.assignee_id !== existing.assignee_id) {
    if (body.assignee_id) {
      const { data: assignee } = await supabase
        .from("profiles")
        .select("display_name, username")
        .eq("id", body.assignee_id)
        .single();
      const assigneeName = assignee?.display_name || assignee?.username || "a developer";

      await recordActivity(supabase, {
        workspaceId: existing.workspace_id,
        actorId: userId,
        eventType: "task_assigned",
        entityType: "task",
        entityId: taskId,
        summary: `${assigneeName} was assigned "${updated.title}"`,
      });

      if (body.assignee_id !== userId) {
        await createNotification(supabase, {
          userId: body.assignee_id,
          workspaceId: existing.workspace_id,
          type: existing.assignee_id ? "task_reassigned" : "task_assigned",
          title: existing.assignee_id ? "Task reassigned to you" : "Task assigned to you",
          body: `${actorName} assigned "${updated.title}" to you.`,
          linkEntityType: "task",
          linkEntityId: taskId,
        });
      }
    }
  }

  return c.json({ task: normalizeTaskRow(updated as Record<string, unknown>) });
});

/**
 * DELETE /api/tasks/:taskId
 */
taskRoutes.delete("/:taskId", async (c) => {
  const userId = c.get("userId");
  const taskId = c.req.param("taskId");
  const supabase = getSupabaseAdmin(c.env);

  const { data: existing } = await supabase
    .from("tasks")
    .select("workspace_id, title")
    .eq("id", taskId)
    .maybeSingle();

  if (!existing) {
    throw new ApiError(404, "TASK_NOT_FOUND", "Task not found");
  }

  await requireWorkspacePermission(supabase, existing.workspace_id, userId, "tasks:delete");

  await supabase.from("tasks").delete().eq("id", taskId);

  await recordAuditLog(supabase, {
    workspaceId: existing.workspace_id,
    actorId: userId,
    action: "task.deleted",
    targetType: "task",
    targetId: taskId,
    metadata: { title: existing.title },
  });

  return c.json({ ok: true });
});

/**
 * GET /api/tasks/:taskId/comments
 */
taskRoutes.get("/:taskId/comments", async (c) => {
  const userId = c.get("userId");
  const taskId = c.req.param("taskId");
  const supabase = getSupabaseAdmin(c.env);

  const { data: task } = await supabase
    .from("tasks")
    .select("workspace_id")
    .eq("id", taskId)
    .maybeSingle();

  if (!task) {
    throw new ApiError(404, "TASK_NOT_FOUND", "Task not found");
  }

  await requireWorkspacePermission(supabase, task.workspace_id, userId, "workspace:read");

  const { data, error } = await supabase
    .from("task_comments")
    .select("*, author:profiles(*)")
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new ApiError(500, "COMMENTS_FETCH_FAILED", "Failed to load task comments");
  }

  return c.json({ comments: data ?? [] });
});

/**
 * POST /api/tasks/:taskId/comments
 */
taskRoutes.post("/:taskId/comments", async (c) => {
  const userId = c.get("userId");
  const taskId = c.req.param("taskId");
  const body = CreateCommentSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  const { data: task } = await supabase
    .from("tasks")
    .select("workspace_id, title, assignee_id, creator_id")
    .eq("id", taskId)
    .maybeSingle();

  if (!task) {
    throw new ApiError(404, "TASK_NOT_FOUND", "Task not found");
  }

  await requireWorkspacePermission(supabase, task.workspace_id, userId, "tasks:comment");

  const { data: comment, error } = await supabase
    .from("task_comments")
    .insert({
      task_id: taskId,
      author_id: userId,
      body: body.body.trim(),
    })
    .select("*, author:profiles(*)")
    .single();

  if (error || !comment) {
    throw new ApiError(500, "COMMENT_CREATE_FAILED", "Failed to post comment");
  }

  const authorName =
    (comment.author as { display_name?: string; username?: string } | null)?.display_name ||
    (comment.author as { username?: string } | null)?.username ||
    "A teammate";

  await recordActivity(supabase, {
    workspaceId: task.workspace_id,
    actorId: userId,
    eventType: "task_commented",
    entityType: "task",
    entityId: taskId,
    summary: `${authorName} commented on "${task.title}"`,
  });

  // Notify assignee and creator (if different from commenter)
  const recipients = new Set<string>();
  if (task.assignee_id && task.assignee_id !== userId) recipients.add(task.assignee_id);
  if (task.creator_id && task.creator_id !== userId) recipients.add(task.creator_id);

  await Promise.all(
    Array.from(recipients).map((recipientId) =>
      createNotification(supabase, {
        userId: recipientId,
        workspaceId: task.workspace_id,
        type: "task_comment",
        title: `New comment on "${task.title}"`,
        body: `${authorName}: ${body.body.slice(0, 120)}`,
        linkEntityType: "task",
        linkEntityId: taskId,
      })
    )
  );

  return c.json({ comment }, 201);
});

/**
 * GET /api/tasks/labels?workspace_id=...
 */
taskRoutes.get("/labels/list", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.query("workspace_id");
  if (!workspaceId) {
    throw new ApiError(400, "MISSING_WORKSPACE_ID", "workspace_id is required");
  }

  const supabase = getSupabaseAdmin(c.env);
  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:read");

  const { data } = await supabase
    .from("task_labels")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("name", { ascending: true });

  return c.json({ labels: data ?? [] });
});

/**
 * POST /api/tasks/labels?workspace_id=...
 */
taskRoutes.post("/labels", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.query("workspace_id");
  if (!workspaceId) {
    throw new ApiError(400, "MISSING_WORKSPACE_ID", "workspace_id is required");
  }

  const body = CreateLabelSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);
  await requireWorkspacePermission(supabase, workspaceId, userId, "labels:manage");

  const { data: label, error } = await supabase
    .from("task_labels")
    .insert({ workspace_id: workspaceId, name: body.name.trim(), color: body.color })
    .select("*")
    .single();

  if (error || !label) {
    throw new ApiError(409, "LABEL_CREATE_FAILED", "Label already exists or could not be created");
  }

  return c.json({ label }, 201);
});
