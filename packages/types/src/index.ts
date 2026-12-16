import { z } from "zod";

// ============================================================================
// Core Enums & Constants
// ============================================================================

export const WORKSPACE_ROLES = ["owner", "admin", "developer", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const WorkspaceRoleSchema = z.enum(WORKSPACE_ROLES);

export const TASK_STATUSES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TaskStatusSchema = z.enum(TASK_STATUSES);

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const TaskPrioritySchema = z.enum(TASK_PRIORITIES);

export const INVITATION_STATUSES = [
  "pending",
  "accepted",
  "revoked",
  "expired",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  "task_assigned",
  "task_reassigned",
  "task_comment",
  "deadline_approaching",
  "task_overdue",
  "workspace_invite",
  "repo_event",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const ACTIVITY_TYPES = [
  "task_created",
  "task_updated",
  "task_assigned",
  "task_status_changed",
  "task_completed",
  "task_commented",
  "repo_connected",
  "repo_disconnected",
  "repo_synced",
  "pr_opened",
  "pr_merged",
  "issue_opened",
  "member_joined",
  "member_role_changed",
  "member_removed",
  "project_created",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

// ============================================================================
// Domain Entities
// ============================================================================

export interface Profile {
  id: string;
  github_id: number;
  username: string;
  display_name: string | null;
  email: string | null;
  avatar_url: string | null;
  bio: string | null;
  location: string | null;
  company: string | null;
  theme_preference: "dark" | "light" | "system";
  notification_preferences: NotificationPreferences;
  last_active_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationPreferences {
  desktop_enabled: boolean;
  task_assigned: boolean;
  task_comment: boolean;
  deadline_approaching: boolean;
  task_overdue: boolean;
  repo_events: boolean;
}

export interface GitHubAccount {
  id: string;
  user_id: string;
  github_user_id: number;
  username: string;
  avatar_url: string | null;
  scopes: string[];
  is_primary: boolean;
  connected_at: string;
  last_synced_at: string | null;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  avatar_url: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  joined_at: string;
  profile?: Profile;
  assigned_task_count?: number;
  completed_task_count?: number;
}

export interface WorkspaceWithRole extends Workspace {
  role: WorkspaceRole;
  member_count?: number;
  repo_count?: number;
  open_task_count?: number;
}

export interface WorkspaceInvitation {
  id: string;
  workspace_id: string;
  invited_by: string;
  email: string | null;
  github_username: string | null;
  role: Exclude<WorkspaceRole, "owner">;
  status: InvitationStatus;
  token?: string;
  expires_at: string;
  created_at: string;
  workspace_name?: string;
}

export interface Repository {
  id: string;
  github_repo_id: number;
  owner_login: string;
  name: string;
  full_name: string;
  description: string | null;
  is_private: boolean;
  default_branch: string;
  language: string | null;
  stars_count: number;
  open_issues_count: number;
  open_prs_count: number;
  html_url: string;
  github_updated_at: string | null;
  last_synced_at: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceRepository {
  id: string;
  workspace_id: string;
  repository_id: string;
  connected_by: string;
  webhook_id: number | null;
  connected_at: string;
  repository: Repository;
}

export interface GitHubCommitSummary {
  sha: string;
  short_sha: string;
  message: string;
  author_name: string;
  author_login: string | null;
  author_avatar: string | null;
  date: string;
  html_url: string;
}

export interface GitHubContributor {
  login: string;
  avatar_url: string;
  contributions: number;
  html_url: string;
}

export interface GitHubPullRequest {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  author_login: string;
  author_avatar: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  head_ref: string;
  base_ref: string;
}

export interface GitHubIssue {
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  author_login: string;
  author_avatar: string | null;
  labels: Array<{ name: string; color: string }>;
  html_url: string;
  created_at: string;
  updated_at: string;
  linked_task_id?: string | null;
}

export interface RepositoryDetails {
  repository: Repository;
  commits: GitHubCommitSummary[];
  contributors: GitHubContributor[];
  pull_requests: GitHubPullRequest[];
  issues: GitHubIssue[];
}

export interface Project {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  status: "active" | "paused" | "completed" | "archived";
  color: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  repository_ids?: string[];
  member_ids?: string[];
  total_tasks?: number;
  completed_tasks?: number;
}

export interface TaskLabel {
  id: string;
  workspace_id: string;
  name: string;
  color: string;
  created_at: string;
}

export interface TaskComment {
  id: string;
  task_id: string;
  author_id: string;
  body: string;
  created_at: string;
  updated_at: string;
  author?: Profile;
}

export interface Task {
  id: string;
  workspace_id: string;
  project_id: string | null;
  repository_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  position: number;
  assignee_id: string | null;
  creator_id: string;
  due_date: string | null;
  github_issue_number: number | null;
  github_issue_url: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  assignee?: Profile | null;
  creator?: Profile | null;
  repository?: Repository | null;
  labels?: TaskLabel[];
  comment_count?: number;
}

export interface ActivityEvent {
  id: string;
  workspace_id: string;
  actor_id: string | null;
  event_type: ActivityType;
  entity_type: "task" | "repository" | "project" | "workspace" | "member" | "pull_request" | "issue";
  entity_id: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
  actor?: Profile | null;
}

export interface Notification {
  id: string;
  user_id: string;
  workspace_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  link_entity_type: string | null;
  link_entity_id: string | null;
  is_read: boolean;
  created_at: string;
}

// ============================================================================
// API Request Schemas (Zod)
// ============================================================================

export const StartOAuthRequestSchema = z.object({
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal("S256"),
  redirect_uri: z.string().url(),
  reconnect: z.boolean().optional(),
});
export type StartOAuthRequest = z.infer<typeof StartOAuthRequestSchema>;

export const ExchangeOAuthRequestSchema = z.object({
  code: z.string().min(1),
  state: z.string().min(16),
  code_verifier: z.string().min(43).max(128),
});
export type ExchangeOAuthRequest = z.infer<typeof ExchangeOAuthRequestSchema>;

export const UpdateProfileSchema = z.object({
  display_name: z.string().min(1).max(100).optional(),
  bio: z.string().max(500).nullable().optional(),
  location: z.string().max(120).nullable().optional(),
  company: z.string().max(120).nullable().optional(),
  theme_preference: z.enum(["dark", "light", "system"]).optional(),
  notification_preferences: z
    .object({
      desktop_enabled: z.boolean(),
      task_assigned: z.boolean(),
      task_comment: z.boolean(),
      deadline_approaching: z.boolean(),
      task_overdue: z.boolean(),
      repo_events: z.boolean(),
    })
    .optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(500).nullable().optional(),
});
export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceSchema>;

export const UpdateWorkspaceSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  description: z.string().max(500).nullable().optional(),
});
export type UpdateWorkspaceInput = z.infer<typeof UpdateWorkspaceSchema>;

export const CreateInvitationSchema = z
  .object({
    email: z.string().email().optional(),
    github_username: z.string().min(1).max(39).optional(),
    role: z.enum(["admin", "developer", "viewer"]).default("developer"),
  })
  .refine((data) => Boolean(data.email || data.github_username), {
    message: "Either email or github_username is required",
  });
export type CreateInvitationInput = z.infer<typeof CreateInvitationSchema>;

export const UpdateMemberRoleSchema = z.object({
  role: WorkspaceRoleSchema,
});
export type UpdateMemberRoleInput = z.infer<typeof UpdateMemberRoleSchema>;

export const ConnectRepositorySchema = z.object({
  repository_id: z.string().uuid(),
  setup_webhook: z.boolean().optional().default(false),
});
export type ConnectRepositoryInput = z.infer<typeof ConnectRepositorySchema>;

export const CreateProjectSchema = z.object({
  workspace_id: z.string().uuid(),
  name: z.string().min(2).max(100),
  description: z.string().max(1000).nullable().optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .default("#6366f1"),
  repository_ids: z.array(z.string().uuid()).optional().default([]),
  member_ids: z.array(z.string().uuid()).optional().default([]),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(1000).nullable().optional(),
  status: z.enum(["active", "paused", "completed", "archived"]).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  repository_ids: z.array(z.string().uuid()).optional(),
  member_ids: z.array(z.string().uuid()).optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

export const CreateTaskSchema = z.object({
  workspace_id: z.string().uuid(),
  project_id: z.string().uuid().nullable().optional(),
  repository_id: z.string().uuid().nullable().optional(),
  title: z.string().min(1).max(200),
  description: z.string().max(10000).nullable().optional(),
  status: TaskStatusSchema.optional().default("todo"),
  priority: TaskPrioritySchema.optional().default("medium"),
  assignee_id: z.string().uuid().nullable().optional(),
  due_date: z.string().datetime({ offset: true }).nullable().optional(),
  label_ids: z.array(z.string().uuid()).optional().default([]),
  github_issue_number: z.number().int().positive().nullable().optional(),
  github_issue_url: z.string().url().nullable().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;

export const UpdateTaskSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(10000).nullable().optional(),
  status: TaskStatusSchema.optional(),
  priority: TaskPrioritySchema.optional(),
  position: z.number().int().min(0).optional(),
  assignee_id: z.string().uuid().nullable().optional(),
  project_id: z.string().uuid().nullable().optional(),
  repository_id: z.string().uuid().nullable().optional(),
  due_date: z.string().datetime({ offset: true }).nullable().optional(),
  label_ids: z.array(z.string().uuid()).optional(),
  github_issue_number: z.number().int().positive().nullable().optional(),
  github_issue_url: z.string().url().nullable().optional(),
});
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

export const CreateCommentSchema = z.object({
  body: z.string().min(1).max(5000),
});
export type CreateCommentInput = z.infer<typeof CreateCommentSchema>;

export const CreateLabelSchema = z.object({
  name: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
export type CreateLabelInput = z.infer<typeof CreateLabelSchema>;

// ============================================================================
// Session & Auth Response Types
// ============================================================================

export interface AuthSession {
  access_token: string;
  supabase_access_token: string;
  expires_at: number;
  user: Profile;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
