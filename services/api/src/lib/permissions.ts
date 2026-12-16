import { hasPermission, type Permission } from "@gth/shared";
import type { WorkspaceRole } from "@gth/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "./errors.js";

export interface WorkspaceMembership {
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
}

/**
 * Fetches membership from the database and enforces a specific RBAC permission.
 * Never trusts client-provided role claims.
 */
export async function requireWorkspacePermission(
  supabase: SupabaseClient,
  workspaceId: string,
  userId: string,
  permission: Permission
): Promise<WorkspaceMembership> {
  const { data: membership, error } = await supabase
    .from("workspace_members")
    .select("workspace_id, user_id, role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !membership) {
    throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You do not have access to this workspace");
  }

  const role = membership.role as WorkspaceRole;
  if (!hasPermission(role, permission)) {
    throw new ApiError(
      403,
      "INSUFFICIENT_ROLE",
      `Role '${role}' does not have permission '${permission}'`
    );
  }

  return {
    workspace_id: membership.workspace_id as string,
    user_id: membership.user_id as string,
    role,
  };
}

export async function assertWorkspaceMember(
  supabase: SupabaseClient,
  workspaceId: string,
  targetUserId: string
): Promise<void> {
  const { data } = await supabase
    .from("workspace_members")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", targetUserId)
    .maybeSingle();

  if (!data) {
    throw new ApiError(
      400,
      "ASSIGNEE_NOT_IN_WORKSPACE",
      "Tasks can only be assigned to members of the same workspace"
    );
  }
}
