import { CreateProjectSchema, UpdateProjectSchema } from "@gth/types";
import { Hono } from "hono";
import type { AppBindings } from "../env.js";
import { ApiError } from "../lib/errors.js";
import { requireWorkspacePermission } from "../lib/permissions.js";
import { getSupabaseAdmin, recordActivity } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";

export const projectRoutes = new Hono<AppBindings>();
projectRoutes.use("*", requireAuth);

/**
 * GET /api/projects?workspace_id=...
 */
projectRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.query("workspace_id");
  if (!workspaceId) {
    throw new ApiError(400, "MISSING_WORKSPACE_ID", "workspace_id query parameter is required");
  }

  const supabase = getSupabaseAdmin(c.env);
  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:read");

  const [{ data: projects, error }, { data: tasks }, { data: projRepos }, { data: projMembers }] =
    await Promise.all([
      supabase
        .from("projects")
        .select("*")
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false }),
      supabase.from("tasks").select("project_id, status").eq("workspace_id", workspaceId),
      supabase.from("project_repositories").select("project_id, repository_id"),
      supabase.from("project_members").select("project_id, user_id"),
    ]);

  if (error) {
    throw new ApiError(500, "PROJECTS_FETCH_FAILED", "Failed to load projects");
  }

  const enriched = (projects ?? []).map((p) => {
    const projectTasks = (tasks ?? []).filter((t) => t.project_id === p.id);
    return {
      ...p,
      repository_ids: (projRepos ?? [])
        .filter((r) => r.project_id === p.id)
        .map((r) => r.repository_id),
      member_ids: (projMembers ?? [])
        .filter((m) => m.project_id === p.id)
        .map((m) => m.user_id),
      total_tasks: projectTasks.length,
      completed_tasks: projectTasks.filter((t) => t.status === "done").length,
    };
  });

  return c.json({ projects: enriched });
});

/**
 * POST /api/projects
 */
projectRoutes.post("/", async (c) => {
  const userId = c.get("userId");
  const body = CreateProjectSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, body.workspace_id, userId, "projects:create");

  const { data: project, error } = await supabase
    .from("projects")
    .insert({
      workspace_id: body.workspace_id,
      name: body.name.trim(),
      description: body.description ?? null,
      color: body.color,
      created_by: userId,
    })
    .select("*")
    .single();

  if (error || !project) {
    throw new ApiError(500, "PROJECT_CREATE_FAILED", "Failed to create project");
  }

  if (body.repository_ids.length > 0) {
    await supabase.from("project_repositories").insert(
      body.repository_ids.map((repoId) => ({
        project_id: project.id,
        repository_id: repoId,
      }))
    );
  }

  const memberIds = Array.from(new Set([userId, ...body.member_ids]));
  await supabase.from("project_members").insert(
    memberIds.map((uid) => ({
      project_id: project.id,
      user_id: uid,
    }))
  );

  await recordActivity(supabase, {
    workspaceId: body.workspace_id,
    actorId: userId,
    eventType: "project_created",
    entityType: "project",
    entityId: project.id,
    summary: `Created project "${project.name}"`,
  });

  return c.json(
    {
      project: {
        ...project,
        repository_ids: body.repository_ids,
        member_ids: memberIds,
        total_tasks: 0,
        completed_tasks: 0,
      },
    },
    201
  );
});

/**
 * PATCH /api/projects/:projectId
 */
projectRoutes.patch("/:projectId", async (c) => {
  const userId = c.get("userId");
  const projectId = c.req.param("projectId");
  const body = UpdateProjectSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  const { data: existing } = await supabase
    .from("projects")
    .select("workspace_id")
    .eq("id", projectId)
    .maybeSingle();

  if (!existing) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found");
  }

  await requireWorkspacePermission(supabase, existing.workspace_id, userId, "projects:update");

  const { repository_ids, member_ids, ...fields } = body;
  const { data: updated, error } = await supabase
    .from("projects")
    .update(fields)
    .eq("id", projectId)
    .select("*")
    .single();

  if (error || !updated) {
    throw new ApiError(500, "PROJECT_UPDATE_FAILED", "Failed to update project");
  }

  if (repository_ids !== undefined) {
    await supabase.from("project_repositories").delete().eq("project_id", projectId);
    if (repository_ids.length > 0) {
      await supabase.from("project_repositories").insert(
        repository_ids.map((rid) => ({ project_id: projectId, repository_id: rid }))
      );
    }
  }

  if (member_ids !== undefined) {
    await supabase.from("project_members").delete().eq("project_id", projectId);
    if (member_ids.length > 0) {
      await supabase.from("project_members").insert(
        member_ids.map((uid) => ({ project_id: projectId, user_id: uid }))
      );
    }
  }

  return c.json({ project: updated });
});

/**
 * DELETE /api/projects/:projectId
 */
projectRoutes.delete("/:projectId", async (c) => {
  const userId = c.get("userId");
  const projectId = c.req.param("projectId");
  const supabase = getSupabaseAdmin(c.env);

  const { data: existing } = await supabase
    .from("projects")
    .select("workspace_id")
    .eq("id", projectId)
    .maybeSingle();

  if (!existing) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found");
  }

  await requireWorkspacePermission(supabase, existing.workspace_id, userId, "projects:delete");
  await supabase.from("projects").delete().eq("id", projectId);

  return c.json({ ok: true });
});
