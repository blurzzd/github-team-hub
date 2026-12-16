import { hasPermission } from "@gth/shared";
import type {
  CreateTaskInput,
  GitHubAccount,
  Profile,
  Task,
  TaskStatus,
  UpdateTaskInput,
} from "@gth/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Plus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthWelcome } from "@/components/AuthWelcome";
import { Sidebar, type NavSection } from "@/components/Sidebar";
import { TaskModal } from "@/components/TaskModal";
import { Button } from "@/components/ui/button";
import { api, setApiAccessToken } from "@/lib/api";
import { useWorkspaceRealtime } from "@/lib/realtime";
import {
  awaitGitHubOAuthCallback,
  clearSecureSession,
  loadDesktopSettings,
  loadSecureSession,
  openExternalUrl,
  prepareGitHubOAuth,
  saveDesktopSettings,
  saveSecureSession,
  type DesktopSettings,
} from "@/lib/tauri";
import { ActivityView } from "@/views/ActivityView";
import { InboxView } from "@/views/InboxView";
import { OverviewView } from "@/views/OverviewView";
import { ProjectsView } from "@/views/ProjectsView";
import { RepositoriesView } from "@/views/RepositoriesView";
import { SettingsView } from "@/views/SettingsView";
import { TasksView } from "@/views/TasksView";
import { TeamView } from "@/views/TeamView";

export function App() {
  const queryClient = useQueryClient();

  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<Profile | null>(null);
  const [githubAccounts, setGithubAccounts] = useState<GitHubAccount[]>([]);
  const [supabaseToken, setSupabaseToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>("overview");
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [settings, setSettings] = useState<DesktopSettings>({
    theme: "dark",
    native_notifications: true,
    launch_at_login: false,
    active_workspace_id: null,
    compact_mode: false,
  });

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [quickCreateStatus, setQuickCreateStatus] = useState<TaskStatus>("todo");

  // Apply dark/light class to document root
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "light") {
      root.classList.remove("dark");
    } else {
      root.classList.add("dark");
    }
  }, [settings.theme]);

  // Restore session & desktop settings on startup
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedSettings, storedSession] = await Promise.all([
          loadDesktopSettings(),
          loadSecureSession(),
        ]);
        if (!mounted) return;
        setSettings(loadedSettings);
        if (loadedSettings.active_workspace_id) {
          setActiveWorkspaceId(loadedSettings.active_workspace_id);
        }

        if (storedSession && storedSession.expires_at * 1000 > Date.now()) {
          setApiAccessToken(storedSession.access_token);
          setSupabaseToken(storedSession.supabase_access_token);
          const me = await api.getMe();
          if (!mounted) return;
          setUser(me.user);
          setGithubAccounts(me.github_accounts);
        }
      } catch {
        setApiAccessToken(null);
        await clearSecureSession().catch(() => undefined);
      } finally {
        if (mounted) setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // GitHub OAuth PKCE flow via Rust loopback server + Cloudflare Worker
  const handleGitHubSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      const prepared = await prepareGitHubOAuth();
      const { authorize_url } = await api.startGitHubOAuth({
        code_challenge: prepared.pkce.code_challenge,
        code_challenge_method: prepared.pkce.code_challenge_method,
        redirect_uri: prepared.redirect_uri,
      });
      await openExternalUrl(authorize_url);
      const callback = await awaitGitHubOAuthCallback(prepared.session_id, 180);
      const session = await api.exchangeGitHubOAuth({
        code: callback.code,
        state: callback.state,
        code_verifier: prepared.pkce.code_verifier,
      });

      setApiAccessToken(session.access_token);
      setSupabaseToken(session.supabase_access_token);
      await saveSecureSession({
        access_token: session.access_token,
        supabase_access_token: session.supabase_access_token,
        expires_at: session.expires_at,
        user_id: session.user.id,
      });

      const me = await api.getMe();
      setUser(me.user);
      setGithubAccounts(me.github_accounts);
      void queryClient.invalidateQueries();
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : "GitHub sign-in failed. Verify the Cloudflare Worker API is running and configured."
      );
    }
  }, [queryClient]);

  const handleSignOut = useCallback(async () => {
    await api.logout().catch(() => undefined);
    await clearSecureSession().catch(() => undefined);
    setApiAccessToken(null);
    setSupabaseToken(null);
    setUser(null);
    setGithubAccounts([]);
    queryClient.clear();
  }, [queryClient]);

  // Queries
  const workspacesQuery = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => api.listWorkspaces(),
    enabled: Boolean(user),
  });

  const workspaces = workspacesQuery.data?.workspaces ?? [];
  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null,
    [workspaces, activeWorkspaceId]
  );

  useEffect(() => {
    if (activeWorkspace && activeWorkspace.id !== activeWorkspaceId) {
      setActiveWorkspaceId(activeWorkspace.id);
    }
  }, [activeWorkspace, activeWorkspaceId]);

  const wsId = activeWorkspace?.id ?? null;
  const role = activeWorkspace?.role ?? "viewer";

  const tasksQuery = useQuery({
    queryKey: ["tasks", wsId],
    queryFn: () => api.listTasks({ workspaceId: wsId! }),
    enabled: Boolean(wsId),
  });

  const membersQuery = useQuery({
    queryKey: ["members", wsId],
    queryFn: () => api.listWorkspaceMembers(wsId!),
    enabled: Boolean(wsId),
  });

  const wsReposQuery = useQuery({
    queryKey: ["workspace-repos", wsId],
    queryFn: () => api.listWorkspaceRepositories(wsId!),
    enabled: Boolean(wsId),
  });

  const syncedReposQuery = useQuery({
    queryKey: ["synced-repos"],
    queryFn: () => api.listSyncedRepositories(),
    enabled: Boolean(user),
  });

  const projectsQuery = useQuery({
    queryKey: ["projects", wsId],
    queryFn: () => api.listProjects(wsId!),
    enabled: Boolean(wsId),
  });

  const labelsQuery = useQuery({
    queryKey: ["labels", wsId],
    queryFn: () => api.listLabels(wsId!),
    enabled: Boolean(wsId),
  });

  const activityQuery = useQuery({
    queryKey: ["activity", wsId],
    queryFn: () => api.listWorkspaceActivity(wsId!),
    enabled: Boolean(wsId),
  });

  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.listNotifications(),
    enabled: Boolean(user),
  });

  // Supabase Realtime subscription
  useWorkspaceRealtime({
    workspaceId: wsId,
    userId: user?.id ?? null,
    supabaseAccessToken: supabaseToken,
    nativeNotificationsEnabled: settings.native_notifications,
  });

  // Optimistic Kanban task move mutation with automatic rollback on failure
  const moveTaskMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: TaskStatus }) =>
      api.updateTask(taskId, { status }),
    onMutate: async ({ taskId, status }) => {
      await queryClient.cancelQueries({ queryKey: ["tasks", wsId] });
      const previous = queryClient.getQueryData<{ tasks: Task[] }>(["tasks", wsId]);
      queryClient.setQueryData<{ tasks: Task[] }>(["tasks", wsId], (old) =>
        old
          ? {
              tasks: old.tasks.map((t) => (t.id === taskId ? { ...t, status } : t)),
            }
          : old
      );
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(["tasks", wsId], ctx.previous);
      }
      setBannerError(err instanceof Error ? err.message : "Failed to move task");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks", wsId] });
      void queryClient.invalidateQueries({ queryKey: ["activity", wsId] });
    },
  });

  const updateSettings = async (patch: Partial<DesktopSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await saveDesktopSettings(next).catch(() => undefined);
  };

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading GitHub Team Hub...
      </div>
    );
  }

  if (!user) {
    return <AuthWelcome onSignInWithGitHub={handleGitHubSignIn} errorMessage={authError} />;
  }

  const tasks = tasksQuery.data?.tasks ?? [];
  const members = membersQuery.data?.members ?? [];
  const connectedRepos = wsReposQuery.data?.repositories ?? [];
  const syncedRepos = syncedReposQuery.data?.repositories ?? [];
  const projects = projectsQuery.data?.projects ?? [];
  const labels = labelsQuery.data?.labels ?? [];
  const activity = activityQuery.data?.events ?? [];
  const notifications = notificationsQuery.data?.notifications ?? [];
  const unreadNotifications = notifications.filter((n) => !n.is_read).length;

  const canCreateTask = hasPermission(role, "tasks:create");
  const canEditTask = hasPermission(role, "tasks:update");
  const canDeleteTask = hasPermission(role, "tasks:delete");

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      <Sidebar
        user={user}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        activeNav={activeNav}
        unreadNotifications={unreadNotifications}
        onSelectNav={setActiveNav}
        onSelectWorkspace={(id) => {
          setActiveWorkspaceId(id);
          void updateSettings({ active_workspace_id: id });
        }}
        onCreateWorkspace={async (name, description) => {
          const { workspace } = await api.createWorkspace({ name, description: description || null });
          await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
          setActiveWorkspaceId(workspace.id);
          void updateSettings({ active_workspace_id: workspace.id });
        }}
        onAcceptInvite={async (token) => {
          const res = await api.acceptInvitation(token);
          await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
          setActiveWorkspaceId(res.workspace_id);
        }}
        onSignOut={() => void handleSignOut()}
      />

      <main className="flex flex-1 flex-col overflow-hidden">
        {bannerError && (
          <div className="flex items-center justify-between border-b border-destructive/30 bg-destructive/10 px-6 py-2 text-xs text-destructive">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-3.5 w-3.5" />
              {bannerError}
            </span>
            <button type="button" onClick={() => setBannerError(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6">
          {!activeWorkspace && activeNav !== "settings" && activeNav !== "inbox" ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <h2 className="text-lg font-semibold">Create your first team workspace</h2>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Use the workspace switcher in the top-left sidebar to create a workspace or join
                one with an invitation token.
              </p>
              <Button
                className="mt-4"
                onClick={async () => {
                  const { workspace } = await api.createWorkspace({
                    name: `${user.username}'s Team`,
                    description: "Default engineering workspace",
                  });
                  await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
                  setActiveWorkspaceId(workspace.id);
                }}
              >
                <Plus className="h-4 w-4" /> Quick Create Workspace
              </Button>
            </div>
          ) : (
            <>
              {activeNav === "overview" && activeWorkspace && (
                <OverviewView
                  user={user}
                  workspaceName={activeWorkspace.name}
                  tasks={tasks}
                  repositories={connectedRepos}
                  activity={activity}
                  onSelectTask={(task) => {
                    setEditingTask(task);
                    setTaskModalOpen(true);
                  }}
                />
              )}

              {activeNav === "my-tasks" && activeWorkspace && (
                <TasksView
                  currentUserId={user.id}
                  tasks={tasks}
                  canEdit={canEditTask}
                  onMoveTask={(taskId, status) => moveTaskMutation.mutate({ taskId, status })}
                  onSelectTask={(task) => {
                    setEditingTask(task);
                    setTaskModalOpen(true);
                  }}
                  onOpenCreate={(status = "todo") => {
                    setEditingTask(null);
                    setQuickCreateStatus(status);
                    setTaskModalOpen(true);
                  }}
                />
              )}

              {activeNav === "inbox" && (
                <InboxView
                  notifications={notifications}
                  onMarkRead={async (id) => {
                    await api.markNotificationRead(id);
                    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
                  }}
                  onMarkAllRead={async () => {
                    await api.markAllNotificationsRead();
                    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
                  }}
                />
              )}

              {activeNav === "projects" && activeWorkspace && (
                <ProjectsView
                  workspaceId={activeWorkspace.id}
                  projects={projects}
                  repositories={connectedRepos}
                  canCreate={hasPermission(role, "projects:create")}
                  onCreateProject={async (input) => {
                    await api.createProject(input);
                    void queryClient.invalidateQueries({ queryKey: ["projects", wsId] });
                  }}
                />
              )}

              {activeNav === "repositories" && activeWorkspace && (
                <RepositoriesView
                  workspaceId={activeWorkspace.id}
                  connectedRepos={connectedRepos}
                  syncedRepos={syncedRepos}
                  canConnect={hasPermission(role, "repos:connect")}
                  canDisconnect={hasPermission(role, "repos:disconnect")}
                  canCreateTask={canCreateTask}
                  onSyncGitHub={async () => {
                    await api.syncGitHubRepositories();
                    await queryClient.invalidateQueries({ queryKey: ["synced-repos"] });
                  }}
                  onConnectRepo={async (repository_id, setup_webhook) => {
                    await api.connectRepository(activeWorkspace.id, {
                      repository_id,
                      setup_webhook,
                    });
                    await queryClient.invalidateQueries({ queryKey: ["workspace-repos", wsId] });
                  }}
                  onDisconnectRepo={async (repositoryId) => {
                    await api.disconnectRepository(activeWorkspace.id, repositoryId);
                    await queryClient.invalidateQueries({ queryKey: ["workspace-repos", wsId] });
                  }}
                  onCreateTaskFromIssue={async (input) => {
                    await api.createTask(input);
                    await queryClient.invalidateQueries({ queryKey: ["tasks", wsId] });
                  }}
                />
              )}

              {activeNav === "team" && activeWorkspace && (
                <TeamView
                  currentUserId={user.id}
                  currentRole={role}
                  members={members}
                  canInvite={hasPermission(role, "members:invite")}
                  canManageRoles={hasPermission(role, "members:change_role")}
                  canRemove={hasPermission(role, "members:remove")}
                  onInvite={async (input) => {
                    const res = await api.createInvitation(activeWorkspace.id, input);
                    return { token: res.invitation.token };
                  }}
                  onChangeRole={async (targetUserId, newRole) => {
                    await api.updateMemberRole(activeWorkspace.id, targetUserId, { role: newRole });
                    await queryClient.invalidateQueries({ queryKey: ["members", wsId] });
                  }}
                  onRemoveMember={async (targetUserId) => {
                    await api.removeMember(activeWorkspace.id, targetUserId);
                    await queryClient.invalidateQueries({ queryKey: ["members", wsId] });
                  }}
                />
              )}

              {activeNav === "activity" && activeWorkspace && <ActivityView events={activity} />}

              {activeNav === "settings" && (
                <SettingsView
                  user={user}
                  githubAccounts={githubAccounts}
                  workspace={activeWorkspace}
                  canUpdateWorkspace={hasPermission(role, "workspace:update")}
                  theme={settings.theme === "light" ? "light" : "dark"}
                  nativeNotifications={settings.native_notifications}
                  onToggleTheme={(theme) => void updateSettings({ theme })}
                  onToggleNativeNotifications={(native_notifications) =>
                    void updateSettings({ native_notifications })
                  }
                  onUpdateProfile={async (input) => {
                    const res = await api.updateProfile(input);
                    setUser(res.user);
                  }}
                  onUpdateWorkspace={async (input) => {
                    if (!activeWorkspace) return;
                    await api.updateWorkspace(activeWorkspace.id, input);
                    await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
                  }}
                  onReconnectGitHub={handleGitHubSignIn}
                  onSignOut={() => void handleSignOut()}
                />
              )}
            </>
          )}
        </div>
      </main>

      {activeWorkspace && (
        <TaskModal
          open={taskModalOpen}
          workspaceId={activeWorkspace.id}
          task={editingTask}
          defaultStatus={quickCreateStatus}
          members={members}
          repositories={connectedRepos}
          projects={projects}
          labels={labels}
          canEdit={editingTask ? canEditTask : canCreateTask}
          canDelete={canDeleteTask}
          onClose={() => setTaskModalOpen(false)}
          onCreate={async (input: CreateTaskInput) => {
            await api.createTask(input);
            await queryClient.invalidateQueries({ queryKey: ["tasks", wsId] });
            await queryClient.invalidateQueries({ queryKey: ["activity", wsId] });
          }}
          onUpdate={async (taskId: string, input: UpdateTaskInput) => {
            await api.updateTask(taskId, input);
            await queryClient.invalidateQueries({ queryKey: ["tasks", wsId] });
            await queryClient.invalidateQueries({ queryKey: ["activity", wsId] });
          }}
          onDelete={async (taskId: string) => {
            await api.deleteTask(taskId);
            await queryClient.invalidateQueries({ queryKey: ["tasks", wsId] });
          }}
        />
      )}
    </div>
  );
}
