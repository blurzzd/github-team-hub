import { canAssignRole, slugifyWorkspaceName } from "@gth/shared";
import {
  ConnectRepositorySchema,
  CreateInvitationSchema,
  CreateWorkspaceSchema,
  UpdateMemberRoleSchema,
  UpdateWorkspaceSchema,
  type WorkspaceRole,
} from "@gth/types";
import { Hono } from "hono";
import type { AppBindings } from "../env.js";
import { generateSecureToken, sha256Hex } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { GitHubClient } from "../lib/github.js";
import { requireWorkspacePermission } from "../lib/permissions.js";
import {
  createNotification,
  getSupabaseAdmin,
  recordActivity,
  recordAuditLog,
} from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";
import { getUserGitHubToken } from "./github.js";

export const workspaceRoutes = new Hono<AppBindings>();
workspaceRoutes.use("*", requireAuth);

/**
 * GET /api/workspaces
 * Lists all workspaces the authenticated user belongs to, along with their role.
 */
workspaceRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const supabase = getSupabaseAdmin(c.env);

  const { data, error } = await supabase
    .from("workspace_members")
    .select("role, workspace:workspaces(*)")
    .eq("user_id", userId);

  if (error) {
    throw new ApiError(500, "WORKSPACES_FETCH_FAILED", "Failed to load workspaces");
  }

  const workspaces = (data ?? [])
    .map((row) => {
      const ws = Array.isArray(row.workspace) ? row.workspace[0] : row.workspace;
      if (!ws || typeof ws !== "object") return null;
      return {
        ...(ws as Record<string, unknown>),
        role: row.role as WorkspaceRole,
      };
    })
    .filter((w): w is Record<string, unknown> & { role: WorkspaceRole } => w !== null);

  return c.json({ workspaces });
});

/**
 * POST /api/workspaces
 * Creates a new workspace and adds the creator as `owner`.
 */
workspaceRoutes.post("/", async (c) => {
  const userId = c.get("userId");
  const body = CreateWorkspaceSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  const slug = `${slugifyWorkspaceName(body.name)}-${generateSecureToken(4).toLowerCase()}`;

  const { data: workspace, error } = await supabase
    .from("workspaces")
    .insert({
      name: body.name.trim(),
      slug,
      description: body.description ?? null,
      created_by: userId,
    })
    .select("*")
    .single();

  if (error || !workspace) {
    throw new ApiError(500, "WORKSPACE_CREATE_FAILED", "Failed to create workspace");
  }

  await supabase.from("workspace_members").insert({
    workspace_id: workspace.id,
    user_id: userId,
    role: "owner",
  });

  // Seed starter labels for the workspace
  await supabase.from("task_labels").insert([
    { workspace_id: workspace.id, name: "bug", color: "#ef4444" },
    { workspace_id: workspace.id, name: "feature", color: "#6366f1" },
    { workspace_id: workspace.id, name: "enhancement", color: "#10b981" },
    { workspace_id: workspace.id, name: "docs", color: "#3b82f6" },
    { workspace_id: workspace.id, name: "infra", color: "#f59e0b" },
  ]);

  await recordAuditLog(supabase, {
    workspaceId: workspace.id,
    actorId: userId,
    action: "workspace.created",
    targetType: "workspace",
    targetId: workspace.id,
    metadata: { name: workspace.name },
  });

  return c.json({ workspace: { ...workspace, role: "owner" as WorkspaceRole } }, 201);
});

/**
 * PATCH /api/workspaces/:workspaceId
 */
workspaceRoutes.patch("/:workspaceId", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const body = UpdateWorkspaceSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:update");

  const { data: updated, error } = await supabase
    .from("workspaces")
    .update(body)
    .eq("id", workspaceId)
    .select("*")
    .single();

  if (error || !updated) {
    throw new ApiError(500, "WORKSPACE_UPDATE_FAILED", "Failed to update workspace");
  }

  await recordAuditLog(supabase, {
    workspaceId,
    actorId: userId,
    action: "workspace.updated",
    targetType: "workspace",
    targetId: workspaceId,
    metadata: body,
  });

  return c.json({ workspace: updated });
});

/**
 * DELETE /api/workspaces/:workspaceId
 */
workspaceRoutes.delete("/:workspaceId", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:delete");

  const { error } = await supabase.from("workspaces").delete().eq("id", workspaceId);
  if (error) {
    throw new ApiError(500, "WORKSPACE_DELETE_FAILED", "Failed to delete workspace");
  }

  return c.json({ ok: true });
});

/**
 * GET /api/workspaces/:workspaceId/members
 */
workspaceRoutes.get("/:workspaceId/members", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:read");

  const [{ data: members, error }, { data: tasks }] = await Promise.all([
    supabase
      .from("workspace_members")
      .select("id, workspace_id, user_id, role, joined_at, profile:profiles(*)")
      .eq("workspace_id", workspaceId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("tasks")
      .select("assignee_id, status")
      .eq("workspace_id", workspaceId)
      .not("assignee_id", "is", null),
  ]);

  if (error) {
    throw new ApiError(500, "MEMBERS_FETCH_FAILED", "Failed to load workspace members");
  }

  const assignedMap = new Map<string, number>();
  const completedMap = new Map<string, number>();
  for (const t of tasks ?? []) {
    const aid = t.assignee_id as string;
    assignedMap.set(aid, (assignedMap.get(aid) ?? 0) + 1);
    if (t.status === "done") {
      completedMap.set(aid, (completedMap.get(aid) ?? 0) + 1);
    }
  }

  const enriched = (members ?? []).map((m) => ({
    ...m,
    assigned_task_count: assignedMap.get(m.user_id as string) ?? 0,
    completed_task_count: completedMap.get(m.user_id as string) ?? 0,
  }));

  return c.json({ members: enriched });
});

/**
 * PATCH /api/workspaces/:workspaceId/members/:targetUserId
 */
workspaceRoutes.patch("/:workspaceId/members/:targetUserId", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const targetUserId = c.req.param("targetUserId");
  const body = UpdateMemberRoleSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  const actor = await requireWorkspacePermission(
    supabase,
    workspaceId,
    userId,
    "members:change_role"
  );

  if (!canAssignRole(actor.role, body.role)) {
    throw new ApiError(403, "ROLE_ESCALATION_DENIED", "You cannot assign this role");
  }

  const { data: updated, error } = await supabase
    .from("workspace_members")
    .update({ role: body.role })
    .eq("workspace_id", workspaceId)
    .eq("user_id", targetUserId)
    .select("*")
    .single();

  if (error || !updated) {
    throw new ApiError(404, "MEMBER_NOT_FOUND", "Workspace member not found");
  }

  await recordAuditLog(supabase, {
    workspaceId,
    actorId: userId,
    action: "member.role_changed",
    targetType: "member",
    targetId: targetUserId,
    metadata: { new_role: body.role },
  });

  await recordActivity(supabase, {
    workspaceId,
    actorId: userId,
    eventType: "member_role_changed",
    entityType: "member",
    entityId: targetUserId,
    summary: `Updated member role to ${body.role}`,
    metadata: { new_role: body.role },
  });

  return c.json({ member: updated });
});

/**
 * DELETE /api/workspaces/:workspaceId/members/:targetUserId
 */
workspaceRoutes.delete("/:workspaceId/members/:targetUserId", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const targetUserId = c.req.param("targetUserId");
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "members:remove");

  const { data: target } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", targetUserId)
    .maybeSingle();

  if (!target) {
    throw new ApiError(404, "MEMBER_NOT_FOUND", "Member not found in workspace");
  }
  if (target.role === "owner") {
    throw new ApiError(400, "CANNOT_REMOVE_OWNER", "Cannot remove the workspace owner");
  }

  await supabase
    .from("workspace_members")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("user_id", targetUserId);

  await recordAuditLog(supabase, {
    workspaceId,
    actorId: userId,
    action: "member.removed",
    targetType: "member",
    targetId: targetUserId,
  });

  return c.json({ ok: true });
});

/**
 * GET /api/workspaces/:workspaceId/invitations
 */
workspaceRoutes.get("/:workspaceId/invitations", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "members:invite");

  const { data, error } = await supabase
    .from("workspace_invitations")
    .select("id, workspace_id, invited_by, email, github_username, role, status, expires_at, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new ApiError(500, "INVITATIONS_FETCH_FAILED", "Failed to load invitations");
  }

  return c.json({ invitations: data ?? [] });
});

/**
 * POST /api/workspaces/:workspaceId/invitations
 * Issues a cryptographically random invitation token (stored hashed in DB).
 */
workspaceRoutes.post("/:workspaceId/invitations", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const body = CreateInvitationSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "members:invite");

  const rawToken = generateSecureToken(24);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: invitation, error } = await supabase
    .from("workspace_invitations")
    .insert({
      workspace_id: workspaceId,
      invited_by: userId,
      email: body.email?.toLowerCase() ?? null,
      github_username: body.github_username?.replace(/^@/, "") ?? null,
      role: body.role,
      token_hash: tokenHash,
      expires_at: expiresAt,
    })
    .select("id, workspace_id, invited_by, email, github_username, role, status, expires_at, created_at")
    .single();

  if (error || !invitation) {
    throw new ApiError(500, "INVITATION_CREATE_FAILED", "Failed to create invitation");
  }

  // If the invited developer already has a profile, send them an in-app notification
  if (body.github_username) {
    const cleanUsername = body.github_username.replace(/^@/, "");
    const { data: existingUser } = await supabase
      .from("profiles")
      .select("id")
      .ilike("username", cleanUsername)
      .maybeSingle();

    if (existingUser) {
      const { data: ws } = await supabase
        .from("workspaces")
        .select("name")
        .eq("id", workspaceId)
        .single();

      await createNotification(supabase, {
        userId: existingUser.id,
        workspaceId,
        type: "workspace_invite",
        title: `Invited to ${ws?.name ?? "a workspace"}`,
        body: `You have been invited as ${body.role}. Use invite code ${rawToken} to join.`,
        linkEntityType: "workspace",
        linkEntityId: workspaceId,
      });
    }
  }

  await recordAuditLog(supabase, {
    workspaceId,
    actorId: userId,
    action: "invitation.created",
    targetType: "invitation",
    targetId: invitation.id,
    metadata: { email: body.email, github_username: body.github_username, role: body.role },
  });

  return c.json({ invitation: { ...invitation, token: rawToken } }, 201);
});

/**
 * POST /api/workspaces/invitations/accept
 * Accepts a workspace invitation using its secure token.
 */
workspaceRoutes.post("/invitations/accept", async (c) => {
  const userId = c.get("userId");
  const { token } = (await c.req.json()) as { token?: string };
  if (!token || typeof token !== "string" || token.length < 16) {
    throw new ApiError(400, "INVALID_TOKEN", "Invalid invitation token");
  }

  const supabase = getSupabaseAdmin(c.env);
  const tokenHash = await sha256Hex(token.trim());

  const { data: invite } = await supabase
    .from("workspace_invitations")
    .select("*")
    .eq("token_hash", tokenHash)
    .eq("status", "pending")
    .maybeSingle();

  if (!invite || new Date(invite.expires_at).getTime() < Date.now()) {
    throw new ApiError(400, "INVITATION_EXPIRED", "Invitation token is invalid or expired");
  }

  await supabase.from("workspace_members").upsert(
    {
      workspace_id: invite.workspace_id,
      user_id: userId,
      role: invite.role,
    },
    { onConflict: "workspace_id,user_id" }
  );

  await supabase
    .from("workspace_invitations")
    .update({
      status: "accepted",
      accepted_by: userId,
      accepted_at: new Date().toISOString(),
    })
    .eq("id", invite.id);

  const { data: profile } = await supabase
    .from("profiles")
    .select("username")
    .eq("id", userId)
    .single();

  await recordActivity(supabase, {
    workspaceId: invite.workspace_id,
    actorId: userId,
    eventType: "member_joined",
    entityType: "member",
    entityId: userId,
    summary: `${profile?.username ?? "A developer"} joined the workspace as ${invite.role}`,
  });

  return c.json({ ok: true, workspace_id: invite.workspace_id });
});

/**
 * GET /api/workspaces/:workspaceId/repositories
 */
workspaceRoutes.get("/:workspaceId/repositories", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:read");

  const { data, error } = await supabase
    .from("workspace_repositories")
    .select("id, workspace_id, repository_id, connected_by, webhook_id, connected_at, repository:repositories(*)")
    .eq("workspace_id", workspaceId)
    .order("connected_at", { ascending: false });

  if (error) {
    throw new ApiError(500, "WORKSPACE_REPOS_FETCH_FAILED", "Failed to load workspace repositories");
  }

  return c.json({ repositories: data ?? [] });
});

/**
 * POST /api/workspaces/:workspaceId/repositories
 * Connects a synced GitHub repository to a workspace (and optionally registers a GitHub webhook).
 */
workspaceRoutes.post("/:workspaceId/repositories", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const body = ConnectRepositorySchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "repos:connect");

  const { data: repo } = await supabase
    .from("repositories")
    .select("*")
    .eq("id", body.repository_id)
    .maybeSingle();

  if (!repo) {
    throw new ApiError(404, "REPOSITORY_NOT_FOUND", "Repository not found");
  }

  let webhookId: number | null = null;
  if (body.setup_webhook && c.env.GITHUB_WEBHOOK_SECRET) {
    try {
      const token = await getUserGitHubToken(supabase, userId, c.env.TOKEN_ENCRYPTION_KEY);
      const gh = new GitHubClient(token);
      const webhookUrl = `${new URL(c.req.url).origin}/api/webhooks/github`;
      webhookId = await gh.createRepositoryWebhook(
        repo.owner_login,
        repo.name,
        webhookUrl,
        c.env.GITHUB_WEBHOOK_SECRET
      );
    } catch {
      // Non-fatal: user may not have repo admin scope to install hooks
    }
  }

  const { data: connection, error } = await supabase
    .from("workspace_repositories")
    .upsert(
      {
        workspace_id: workspaceId,
        repository_id: body.repository_id,
        connected_by: userId,
        webhook_id: webhookId,
      },
      { onConflict: "workspace_id,repository_id" }
    )
    .select("id, workspace_id, repository_id, connected_by, webhook_id, connected_at, repository:repositories(*)")
    .single();

  if (error || !connection) {
    throw new ApiError(500, "REPO_CONNECT_FAILED", "Failed to connect repository");
  }

  await recordActivity(supabase, {
    workspaceId,
    actorId: userId,
    eventType: "repo_connected",
    entityType: "repository",
    entityId: repo.id,
    summary: `Connected repository ${repo.full_name}`,
    metadata: { full_name: repo.full_name, webhook_installed: Boolean(webhookId) },
  });

  return c.json({ workspace_repository: connection }, 201);
});

/**
 * DELETE /api/workspaces/:workspaceId/repositories/:repositoryId
 */
workspaceRoutes.delete("/:workspaceId/repositories/:repositoryId", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const repositoryId = c.req.param("repositoryId");
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "repos:disconnect");

  await supabase
    .from("workspace_repositories")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("repository_id", repositoryId);

  await recordActivity(supabase, {
    workspaceId,
    actorId: userId,
    eventType: "repo_disconnected",
    entityType: "repository",
    entityId: repositoryId,
    summary: "Disconnected a repository from the workspace",
  });

  return c.json({ ok: true });
});

/**
 * GET /api/workspaces/:workspaceId/activity
 */
workspaceRoutes.get("/:workspaceId/activity", async (c) => {
  const userId = c.get("userId");
  const workspaceId = c.req.param("workspaceId");
  const limit = Math.min(Number(c.req.query("limit") ?? 50), 100);
  const supabase = getSupabaseAdmin(c.env);

  await requireWorkspacePermission(supabase, workspaceId, userId, "workspace:read");

  const { data, error } = await supabase
    .from("activity_events")
    .select("*, actor:profiles(*)")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new ApiError(500, "ACTIVITY_FETCH_FAILED", "Failed to load activity feed");
  }

  return c.json({ events: data ?? [] });
});
