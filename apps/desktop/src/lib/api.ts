import type {
  ActivityEvent,
  ApiErrorResponse,
  AuthSession,
  ConnectRepositoryInput,
  CreateCommentInput,
  CreateInvitationInput,
  CreateLabelInput,
  CreateProjectInput,
  CreateTaskInput,
  CreateWorkspaceInput,
  ExchangeOAuthRequest,
  GitHubAccount,
  Notification,
  Profile,
  Project,
  Repository,
  RepositoryDetails,
  StartOAuthRequest,
  Task,
  TaskComment,
  TaskLabel,
  UpdateMemberRoleInput,
  UpdateProfileInput,
  UpdateProjectInput,
  UpdateTaskInput,
  UpdateWorkspaceInput,
  WorkspaceInvitation,
  WorkspaceMember,
  WorkspaceRepository,
  WorkspaceWithRole,
} from "@gth/types";

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") ??
  "http://127.0.0.1:8787";

export class HttpApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "HttpApiError";
  }
}

let activeAccessToken: string | null = null;

export function setApiAccessToken(token: string | null) {
  activeAccessToken = token;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (activeAccessToken) {
    headers.set("Authorization", `Bearer ${activeAccessToken}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let code = "HTTP_ERROR";
    let message = `Request failed with status ${res.status}`;
    try {
      const errBody = (await res.json()) as ApiErrorResponse;
      if (errBody?.error) {
        code = errBody.error.code;
        message = errBody.error.message;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new HttpApiError(res.status, code, message);
  }

  return (await res.json()) as T;
}

export const api = {
  // Auth
  startGitHubOAuth: (body: StartOAuthRequest) =>
    apiFetch<{ authorize_url: string; state: string; expires_at: string }>(
      "/api/auth/github/start",
      { method: "POST", body: JSON.stringify(body) }
    ),

  exchangeGitHubOAuth: (body: ExchangeOAuthRequest) =>
    apiFetch<AuthSession>("/api/auth/github/exchange", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getMe: () => apiFetch<{ user: Profile; github_accounts: GitHubAccount[] }>("/api/auth/me"),

  updateProfile: (body: UpdateProfileInput) =>
    apiFetch<{ user: Profile }>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  disconnectGitHubAccount: (accountId: string) =>
    apiFetch<{ ok: boolean }>(`/api/auth/github/accounts/${accountId}`, {
      method: "DELETE",
    }),

  logout: () => apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  // GitHub Repositories
  listSyncedRepositories: (q?: string) =>
    apiFetch<{ repositories: Repository[] }>(
      `/api/github/repositories${q ? `?q=${encodeURIComponent(q)}` : ""}`
    ),

  syncGitHubRepositories: () =>
    apiFetch<{ synced_count: number }>("/api/github/sync", { method: "POST" }),

  getRepositoryDetails: (owner: string, repo: string, workspaceId?: string) =>
    apiFetch<RepositoryDetails>(
      `/api/github/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/details${
        workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : ""
      }`
    ),

  // Workspaces
  listWorkspaces: () => apiFetch<{ workspaces: WorkspaceWithRole[] }>("/api/workspaces"),

  createWorkspace: (body: CreateWorkspaceInput) =>
    apiFetch<{ workspace: WorkspaceWithRole }>("/api/workspaces", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateWorkspace: (workspaceId: string, body: UpdateWorkspaceInput) =>
    apiFetch<{ workspace: WorkspaceWithRole }>(`/api/workspaces/${workspaceId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteWorkspace: (workspaceId: string) =>
    apiFetch<{ ok: boolean }>(`/api/workspaces/${workspaceId}`, { method: "DELETE" }),

  listWorkspaceMembers: (workspaceId: string) =>
    apiFetch<{ members: WorkspaceMember[] }>(`/api/workspaces/${workspaceId}/members`),

  updateMemberRole: (workspaceId: string, userId: string, body: UpdateMemberRoleInput) =>
    apiFetch<{ member: WorkspaceMember }>(`/api/workspaces/${workspaceId}/members/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  removeMember: (workspaceId: string, userId: string) =>
    apiFetch<{ ok: boolean }>(`/api/workspaces/${workspaceId}/members/${userId}`, {
      method: "DELETE",
    }),

  listInvitations: (workspaceId: string) =>
    apiFetch<{ invitations: WorkspaceInvitation[] }>(
      `/api/workspaces/${workspaceId}/invitations`
    ),

  createInvitation: (workspaceId: string, body: CreateInvitationInput) =>
    apiFetch<{ invitation: WorkspaceInvitation }>(
      `/api/workspaces/${workspaceId}/invitations`,
      { method: "POST", body: JSON.stringify(body) }
    ),

  acceptInvitation: (token: string) =>
    apiFetch<{ ok: boolean; workspace_id: string }>("/api/workspaces/invitations/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),

  listWorkspaceRepositories: (workspaceId: string) =>
    apiFetch<{ repositories: WorkspaceRepository[] }>(
      `/api/workspaces/${workspaceId}/repositories`
    ),

  connectRepository: (workspaceId: string, body: ConnectRepositoryInput) =>
    apiFetch<{ workspace_repository: WorkspaceRepository }>(
      `/api/workspaces/${workspaceId}/repositories`,
      { method: "POST", body: JSON.stringify(body) }
    ),

  disconnectRepository: (workspaceId: string, repositoryId: string) =>
    apiFetch<{ ok: boolean }>(`/api/workspaces/${workspaceId}/repositories/${repositoryId}`, {
      method: "DELETE",
    }),

  listWorkspaceActivity: (workspaceId: string, limit = 50) =>
    apiFetch<{ events: ActivityEvent[] }>(
      `/api/workspaces/${workspaceId}/activity?limit=${limit}`
    ),

  // Projects
  listProjects: (workspaceId: string) =>
    apiFetch<{ projects: Project[] }>(`/api/projects?workspace_id=${encodeURIComponent(workspaceId)}`),

  createProject: (body: CreateProjectInput) =>
    apiFetch<{ project: Project }>("/api/projects", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateProject: (projectId: string, body: UpdateProjectInput) =>
    apiFetch<{ project: Project }>(`/api/projects/${projectId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteProject: (projectId: string) =>
    apiFetch<{ ok: boolean }>(`/api/projects/${projectId}`, { method: "DELETE" }),

  // Tasks
  listTasks: (params: {
    workspaceId: string;
    status?: string;
    priority?: string;
    assigneeId?: string;
    creatorId?: string;
    projectId?: string;
    overdue?: boolean;
    q?: string;
  }) => {
    const sp = new URLSearchParams({ workspace_id: params.workspaceId });
    if (params.status) sp.set("status", params.status);
    if (params.priority) sp.set("priority", params.priority);
    if (params.assigneeId) sp.set("assignee_id", params.assigneeId);
    if (params.creatorId) sp.set("creator_id", params.creatorId);
    if (params.projectId) sp.set("project_id", params.projectId);
    if (params.overdue) sp.set("overdue", "true");
    if (params.q) sp.set("q", params.q);
    return apiFetch<{ tasks: Task[] }>(`/api/tasks?${sp.toString()}`);
  },

  createTask: (body: CreateTaskInput) =>
    apiFetch<{ task: Task }>("/api/tasks", { method: "POST", body: JSON.stringify(body) }),

  updateTask: (taskId: string, body: UpdateTaskInput) =>
    apiFetch<{ task: Task }>(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteTask: (taskId: string) =>
    apiFetch<{ ok: boolean }>(`/api/tasks/${taskId}`, { method: "DELETE" }),

  listComments: (taskId: string) =>
    apiFetch<{ comments: TaskComment[] }>(`/api/tasks/${taskId}/comments`),

  createComment: (taskId: string, body: CreateCommentInput) =>
    apiFetch<{ comment: TaskComment }>(`/api/tasks/${taskId}/comments`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  listLabels: (workspaceId: string) =>
    apiFetch<{ labels: TaskLabel[] }>(
      `/api/tasks/labels/list?workspace_id=${encodeURIComponent(workspaceId)}`
    ),

  createLabel: (workspaceId: string, body: CreateLabelInput) =>
    apiFetch<{ label: TaskLabel }>(
      `/api/tasks/labels?workspace_id=${encodeURIComponent(workspaceId)}`,
      { method: "POST", body: JSON.stringify(body) }
    ),

  // Notifications
  listNotifications: () => apiFetch<{ notifications: Notification[] }>("/api/notifications"),

  markNotificationRead: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: "PATCH" }),

  markAllNotificationsRead: () =>
    apiFetch<{ ok: boolean }>("/api/notifications/read-all", { method: "POST" }),
};
