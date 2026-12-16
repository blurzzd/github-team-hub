import type {
  GitHubAccount,
  Profile,
  UpdateProfileInput,
  UpdateWorkspaceInput,
  WorkspaceWithRole,
} from "@gth/types";
import { Github, Moon, Shield, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, Card, Input, Textarea } from "@/components/ui/primitives";
import { getDesktopAppInfo, type DesktopAppInfo } from "@/lib/tauri";

interface SettingsViewProps {
  user: Profile;
  githubAccounts: GitHubAccount[];
  workspace: WorkspaceWithRole | null;
  canUpdateWorkspace: boolean;
  theme: "dark" | "light";
  nativeNotifications: boolean;
  onToggleTheme: (theme: "dark" | "light") => void;
  onToggleNativeNotifications: (enabled: boolean) => void;
  onUpdateProfile: (input: UpdateProfileInput) => Promise<void>;
  onUpdateWorkspace: (input: UpdateWorkspaceInput) => Promise<void>;
  onReconnectGitHub: () => Promise<void>;
  onSignOut: () => void;
}

export function SettingsView({
  user,
  githubAccounts,
  workspace,
  canUpdateWorkspace,
  theme,
  nativeNotifications,
  onToggleTheme,
  onToggleNativeNotifications,
  onUpdateProfile,
  onUpdateWorkspace,
  onReconnectGitHub,
  onSignOut,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(user.display_name ?? "");
  const [bio, setBio] = useState(user.bio ?? "");
  const [company, setCompany] = useState(user.company ?? "");
  const [wsName, setWsName] = useState(workspace?.name ?? "");
  const [wsDesc, setWsDesc] = useState(workspace?.description ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingWs, setSavingWs] = useState(false);
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);

  useEffect(() => {
    void getDesktopAppInfo().then(setAppInfo);
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await onUpdateProfile({
        display_name: displayName.trim() || user.username,
        bio: bio.trim() || null,
        company: company.trim() || null,
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) return;
    setSavingWs(true);
    try {
      await onUpdateWorkspace({
        name: wsName.trim(),
        description: wsDesc.trim() || null,
      });
    } finally {
      setSavingWs(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-xs text-muted-foreground">
          Manage your profile, GitHub connection, workspace configuration, appearance, and security.
        </p>
      </div>

      {/* Profile */}
      <Card className="p-5">
        <h2 className="mb-4 text-sm font-semibold">Developer Profile</h2>
        <form onSubmit={handleSaveProfile} className="space-y-3.5">
          <div className="flex items-center gap-3">
            <Avatar src={user.avatar_url} name={user.display_name ?? user.username} size="lg" />
            <div>
              <p className="text-sm font-medium">@{user.username}</p>
              <p className="text-xs text-muted-foreground">{user.email ?? "No public email"}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Display Name</label>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Company</label>
              <Input value={company} onChange={(e) => setCompany(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Bio</label>
            <Textarea value={bio} onChange={(e) => setBio(e.target.value)} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={savingProfile}>
              {savingProfile ? "Saving..." : "Save Profile"}
            </Button>
          </div>
        </form>
      </Card>

      {/* GitHub Connection */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">GitHub Connection</h2>
          <Button variant="outline" size="sm" onClick={() => void onReconnectGitHub()}>
            <Github className="h-3.5 w-3.5" /> Reconnect GitHub
          </Button>
        </div>
        {githubAccounts.map((acc) => (
          <div
            key={acc.id}
            className="flex items-center justify-between rounded-md border border-border p-3"
          >
            <div className="flex items-center gap-2.5">
              <Avatar src={acc.avatar_url} name={acc.username} size="sm" />
              <div>
                <p className="text-sm font-medium">@{acc.username}</p>
                <p className="text-[11px] text-muted-foreground">
                  Scopes: {acc.scopes.join(", ") || "read:user"}
                </p>
              </div>
            </div>
            <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              Connected
            </Badge>
          </div>
        ))}
      </Card>

      {/* Appearance & Notifications */}
      <Card className="p-5 space-y-4">
        <h2 className="text-sm font-semibold">Appearance &amp; Notifications</h2>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Color Theme</p>
            <p className="text-xs text-muted-foreground">Dark mode is enabled by default.</p>
          </div>
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant={theme === "dark" ? "default" : "outline"}
              onClick={() => onToggleTheme("dark")}
            >
              <Moon className="h-3.5 w-3.5" /> Dark
            </Button>
            <Button
              size="sm"
              variant={theme === "light" ? "default" : "outline"}
              onClick={() => onToggleTheme("light")}
            >
              <Sun className="h-3.5 w-3.5" /> Light
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border pt-3">
          <div>
            <p className="text-sm font-medium">Native System Notifications</p>
            <p className="text-xs text-muted-foreground">
              Show macOS / Windows notifications for new task assignments and comments.
            </p>
          </div>
          <input
            type="checkbox"
            checked={nativeNotifications}
            onChange={(e) => onToggleNativeNotifications(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
        </div>
      </Card>

      {/* Workspace Settings */}
      {workspace && canUpdateWorkspace && (
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Workspace Settings</h2>
          <form onSubmit={handleSaveWorkspace} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Workspace Name</label>
              <Input value={wsName} onChange={(e) => setWsName(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Description</label>
              <Textarea value={wsDesc} onChange={(e) => setWsDesc(e.target.value)} />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={savingWs}>
                {savingWs ? "Saving..." : "Update Workspace"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Security & Desktop Runtime */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold">Security &amp; Desktop Runtime</h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Session tokens are stored in your operating system keychain. GitHub OAuth tokens are
          encrypted with AES-256-GCM server-side in Supabase and never exposed to the client.
        </p>
        {appInfo && (
          <p className="font-mono text-[11px] text-muted-foreground">
            {appInfo.name} v{appInfo.version} ({appInfo.os}/{appInfo.arch})
          </p>
        )}
        <div>
          <Button variant="destructive" size="sm" onClick={onSignOut}>
            Sign Out of This Device
          </Button>
        </div>
      </Card>
    </div>
  );
}
