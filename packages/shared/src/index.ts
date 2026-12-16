import type { Task, TaskPriority, TaskStatus, WorkspaceRole } from "@gth/types";

// ============================================================================
// RBAC Permission Matrix
// ============================================================================

export type Permission =
  | "workspace:read"
  | "workspace:update"
  | "workspace:delete"
  | "members:invite"
  | "members:remove"
  | "members:change_role"
  | "repos:connect"
  | "repos:disconnect"
  | "projects:create"
  | "projects:update"
  | "projects:delete"
  | "tasks:create"
  | "tasks:update"
  | "tasks:delete"
  | "tasks:assign"
  | "tasks:comment"
  | "labels:manage";

const ROLE_PERMISSIONS: Record<WorkspaceRole, ReadonlySet<Permission>> = {
  owner: new Set<Permission>([
    "workspace:read",
    "workspace:update",
    "workspace:delete",
    "members:invite",
    "members:remove",
    "members:change_role",
    "repos:connect",
    "repos:disconnect",
    "projects:create",
    "projects:update",
    "projects:delete",
    "tasks:create",
    "tasks:update",
    "tasks:delete",
    "tasks:assign",
    "tasks:comment",
    "labels:manage",
  ]),
  admin: new Set<Permission>([
    "workspace:read",
    "workspace:update",
    "members:invite",
    "members:remove",
    "members:change_role",
    "repos:connect",
    "repos:disconnect",
    "projects:create",
    "projects:update",
    "projects:delete",
    "tasks:create",
    "tasks:update",
    "tasks:delete",
    "tasks:assign",
    "tasks:comment",
    "labels:manage",
  ]),
  developer: new Set<Permission>([
    "workspace:read",
    "repos:connect",
    "projects:create",
    "projects:update",
    "tasks:create",
    "tasks:update",
    "tasks:assign",
    "tasks:comment",
    "labels:manage",
  ]),
  viewer: new Set<Permission>(["workspace:read", "tasks:comment"]),
};

export function hasPermission(role: WorkspaceRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function canAssignRole(actorRole: WorkspaceRole, targetRole: WorkspaceRole): boolean {
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return targetRole !== "owner";
  return false;
}

// ============================================================================
// Task Status & Priority Metadata
// ============================================================================

export const TASK_STATUS_META: Record<
  TaskStatus,
  { label: string; color: string; dotClass: string }
> = {
  backlog: { label: "Backlog", color: "#71717a", dotClass: "bg-zinc-400" },
  todo: { label: "To Do", color: "#3b82f6", dotClass: "bg-blue-500" },
  in_progress: { label: "In Progress", color: "#f59e0b", dotClass: "bg-amber-500" },
  in_review: { label: "In Review", color: "#8b5cf6", dotClass: "bg-violet-500" },
  done: { label: "Done", color: "#10b981", dotClass: "bg-emerald-500" },
};

export const TASK_PRIORITY_META: Record<
  TaskPriority,
  { label: string; rank: number; color: string; badgeClass: string }
> = {
  low: {
    label: "Low",
    rank: 1,
    color: "#71717a",
    badgeClass: "text-zinc-400 bg-zinc-500/10 border-zinc-500/20",
  },
  medium: {
    label: "Medium",
    rank: 2,
    color: "#3b82f6",
    badgeClass: "text-blue-400 bg-blue-500/10 border-blue-500/20",
  },
  high: {
    label: "High",
    rank: 3,
    color: "#f59e0b",
    badgeClass: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  },
  urgent: {
    label: "Urgent",
    rank: 4,
    color: "#ef4444",
    badgeClass: "text-red-400 bg-red-500/10 border-red-500/20",
  },
};

// ============================================================================
// Task & Date Helpers
// ============================================================================

export function isTaskOverdue(
  task: Pick<Task, "due_date" | "status">,
  now: Date = new Date()
): boolean {
  if (!task.due_date || task.status === "done") return false;
  return new Date(task.due_date).getTime() < now.getTime();
}

export function isDeadlineApproaching(
  task: Pick<Task, "due_date" | "status">,
  withinHours = 48,
  now: Date = new Date()
): boolean {
  if (!task.due_date || task.status === "done") return false;
  const dueMs = new Date(task.due_date).getTime();
  const nowMs = now.getTime();
  return dueMs >= nowMs && dueMs - nowMs <= withinHours * 3_600_000;
}

export function slugifyWorkspaceName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "workspace";
}

export function formatRelativeTime(isoDate: string, now: Date = new Date()): string {
  const diffMs = now.getTime() - new Date(isoDate).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(isoDate).toLocaleDateString();
}

export function sortTasksByPriorityAndDueDate(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const pDiff = TASK_PRIORITY_META[b.priority].rank - TASK_PRIORITY_META[a.priority].rank;
    if (pDiff !== 0) return pDiff;
    if (a.due_date && b.due_date) {
      return new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
    }
    if (a.due_date) return -1;
    if (b.due_date) return 1;
    return a.position - b.position;
  });
}

// ============================================================================
// Retry Helper for Transient Network / Rate Limit Failures
// ============================================================================

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number; shouldRetry?: (err: unknown) => boolean } = {}
): Promise<T> {
  const { maxAttempts = 3, baseDelayMs = 250, shouldRetry = () => true } = options;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !shouldRetry(err)) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}
