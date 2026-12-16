import { canAssignRole } from "@gth/shared";
import {
  WORKSPACE_ROLES,
  type CreateInvitationInput,
  type WorkspaceMember,
  type WorkspaceRole,
} from "@gth/types";
import { Copy, Trash2, UserPlus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, Card, Input, Modal } from "@/components/ui/primitives";

interface TeamViewProps {
  currentUserId: string;
  currentRole: WorkspaceRole;
  members: WorkspaceMember[];
  canInvite: boolean;
  canManageRoles: boolean;
  canRemove: boolean;
  onInvite: (input: CreateInvitationInput) => Promise<{ token?: string }>;
  onChangeRole: (userId: string, role: WorkspaceRole) => Promise<void>;
  onRemoveMember: (userId: string) => Promise<void>;
}

export function TeamView({
  currentUserId,
  currentRole,
  members,
  canInvite,
  canManageRoles,
  canRemove,
  onInvite,
  onChangeRole,
  onRemoveMember,
}: TeamViewProps) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [githubUsername, setGithubUsername] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<WorkspaceRole, "owner">>("developer");
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubUsername.trim() && !email.trim()) return;
    setSubmitting(true);
    try {
      const res = await onInvite({
        github_username: githubUsername.trim() || undefined,
        email: email.trim() || undefined,
        role,
      });
      setIssuedToken(res.token ?? null);
      setGithubUsername("");
      setEmail("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Team</h1>
          <p className="text-xs text-muted-foreground">
            {members.length} workspace member{members.length === 1 ? "" : "s"} with role-based
            permissions.
          </p>
        </div>
        {canInvite && (
          <Button
            size="sm"
            onClick={() => {
              setIssuedToken(null);
              setInviteOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" /> Invite Developer
          </Button>
        )}
      </div>

      <Card className="divide-y divide-border overflow-hidden">
        {members.map((m) => {
          const isOnline =
            m.profile?.last_active_at &&
            Date.now() - new Date(m.profile.last_active_at).getTime() < 15 * 60 * 1000;
          return (
            <div
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
            >
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Avatar
                    src={m.profile?.avatar_url}
                    name={m.profile?.display_name ?? m.profile?.username ?? "Member"}
                  />
                  <span
                    className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-card ${
                      isOnline ? "bg-emerald-500" : "bg-zinc-500"
                    }`}
                    title={isOnline ? "Active recently" : "Offline"}
                  />
                </div>
                <div>
                  <p className="text-sm font-medium">
                    {m.profile?.display_name ?? m.profile?.username}
                    {m.user_id === currentUserId && (
                      <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">@{m.profile?.username}</p>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="text-right text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{m.assigned_task_count ?? 0}</span>{" "}
                  assigned •{" "}
                  <span className="font-medium text-emerald-400">
                    {m.completed_task_count ?? 0}
                  </span>{" "}
                  done
                </div>

                {canManageRoles && m.role !== "owner" && m.user_id !== currentUserId ? (
                  <select
                    value={m.role}
                    onChange={(e) => void onChangeRole(m.user_id, e.target.value as WorkspaceRole)}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs capitalize"
                  >
                    {WORKSPACE_ROLES.filter((r) => canAssignRole(currentRole, r)).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Badge className="capitalize">{m.role}</Badge>
                )}

                {canRemove && m.role !== "owner" && m.user_id !== currentUserId && (
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Remove member"
                    onClick={() => void onRemoveMember(m.user_id)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </Card>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Developer to Workspace"
        description="Generate a secure single-use invitation token valid for 7 days."
      >
        {issuedToken ? (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Share this invite token with your teammate. They can redeem it from the workspace
              switcher.
            </p>
            <div className="flex items-center gap-2">
              <Input readOnly value={issuedToken} className="font-mono text-xs" />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void navigator.clipboard.writeText(issuedToken)}
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </Button>
            </div>
            <div className="flex justify-end pt-2">
              <Button onClick={() => setInviteOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInvite} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium">GitHub Username</label>
              <Input
                placeholder="octocat"
                value={githubUsername}
                onChange={(e) => setGithubUsername(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Email (optional)</label>
              <Input
                type="email"
                placeholder="dev@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as Exclude<WorkspaceRole, "owner">)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm capitalize"
              >
                <option value="admin">Admin</option>
                <option value="developer">Developer</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Creating..." : "Create Invitation"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
