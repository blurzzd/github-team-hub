import type { Profile, WorkspaceWithRole } from "@gth/types";
import {
  Activity,
  Bell,
  CheckSquare,
  ChevronDown,
  FolderGit2,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Plus,
  Settings,
  Ticket,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Input, Modal, Textarea } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export type NavSection =
  | "overview"
  | "my-tasks"
  | "inbox"
  | "projects"
  | "repositories"
  | "team"
  | "activity"
  | "settings";

interface SidebarProps {
  user: Profile;
  workspaces: WorkspaceWithRole[];
  activeWorkspace: WorkspaceWithRole | null;
  activeNav: NavSection;
  unreadNotifications: number;
  onSelectNav: (nav: NavSection) => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (name: string, description: string) => Promise<void>;
  onAcceptInvite: (token: string) => Promise<void>;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "my-tasks", label: "My Tasks", icon: CheckSquare },
  { id: "inbox", label: "Inbox", icon: Bell },
  { id: "projects", label: "Projects", icon: FolderKanban },
  { id: "repositories", label: "Repositories", icon: FolderGit2 },
  { id: "team", label: "Team", icon: Users },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings },
];

export function Sidebar({
  user,
  workspaces,
  activeWorkspace,
  activeNav,
  unreadNotifications,
  onSelectNav,
  onSelectWorkspace,
  onCreateWorkspace,
  onAcceptInvite,
  onSignOut,
}: SidebarProps) {
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [wsName, setWsName] = useState("");
  const [wsDesc, setWsDesc] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) return;
    setSubmitting(true);
    try {
      await onCreateWorkspace(wsName.trim(), wsDesc.trim());
      setWsName("");
      setWsDesc("");
      setCreateOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken.trim()) return;
    setSubmitting(true);
    try {
      await onAcceptInvite(inviteToken.trim());
      setInviteToken("");
      setJoinOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside className="flex h-screen w-60 shrink-0 flex-col border-r border-border bg-card/60">
      {/* Workspace switcher */}
      <div className="relative border-b border-border p-3">
        <button
          type="button"
          onClick={() => setWsMenuOpen((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
              {(activeWorkspace?.name ?? "GH").slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold leading-tight">
                {activeWorkspace?.name ?? "Select Workspace"}
              </p>
              <p className="truncate text-[11px] capitalize text-muted-foreground">
                {activeWorkspace?.role ?? "No workspace"}
              </p>
            </div>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>

        {wsMenuOpen && (
          <div className="absolute left-3 right-3 top-14 z-40 rounded-lg border border-border bg-card p-1.5 shadow-xl">
            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Workspaces
            </p>
            <div className="max-h-48 space-y-0.5 overflow-y-auto">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    onSelectWorkspace(ws.id);
                    setWsMenuOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-accent",
                    ws.id === activeWorkspace?.id && "bg-accent font-medium"
                  )}
                >
                  <span className="truncate">{ws.name}</span>
                  <span className="text-[10px] capitalize text-muted-foreground">{ws.role}</span>
                </button>
              ))}
            </div>
            <div className="mt-1.5 border-t border-border pt-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setWsMenuOpen(false);
                  setCreateOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-primary hover:bg-accent"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setWsMenuOpen(false);
                  setJoinOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Ticket className="h-3.5 w-3.5" />
                Join with Invite Code
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectNav(item.id)}
              className={cn(
                "flex w-full items-center justify-between rounded-md px-2.5 py-2 text-sm transition-colors",
                active
                  ? "bg-accent font-medium text-foreground"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={cn("h-4 w-4", active && "text-primary")} />
                {item.label}
              </span>
              {item.id === "inbox" && unreadNotifications > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                  {unreadNotifications}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Current User Footer */}
      <div className="border-t border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Avatar src={user.avatar_url} name={user.display_name ?? user.username} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium">{user.display_name ?? user.username}</p>
              <p className="truncate text-[11px] text-muted-foreground">@{user.username}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            title="Sign out"
            onClick={onSignOut}
            className="text-muted-foreground hover:text-destructive"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Create Workspace Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Team Workspace"
        description="Organize repositories, projects, and tasks for your engineering team."
      >
        <form onSubmit={handleCreateWorkspace} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Workspace Name</label>
            <Input
              placeholder="e.g. Core Infrastructure"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <Textarea
              placeholder="What does this team build?"
              value={wsDesc}
              onChange={(e) => setWsDesc(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Creating..." : "Create Workspace"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Join Workspace Modal */}
      <Modal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        title="Join Workspace"
        description="Paste the invitation token shared by a workspace admin."
      >
        <form onSubmit={handleJoinWorkspace} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Invitation Token</label>
            <Input
              placeholder="Paste invite token..."
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setJoinOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Joining..." : "Join Workspace"}
            </Button>
          </div>
        </form>
      </Modal>
    </aside>
  );
}
