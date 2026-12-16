import { GitBranch, Github, Layers, ShieldCheck, Users } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";

interface AuthWelcomeProps {
  onSignInWithGitHub: () => Promise<void>;
  errorMessage?: string | null;
}

export function AuthWelcome({ onSignInWithGitHub, errorMessage }: AuthWelcomeProps) {
  const [loading, setLoading] = useState(false);

  const handleSignIn = async () => {
    setLoading(true);
    try {
      await onSignInWithGitHub();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/30">
            <GitBranch className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">GitHub Team Hub</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Shared workspaces, Kanban boards, and real-time collaboration connected directly to
            your GitHub repositories.
          </p>
        </div>

        <Card className="p-6 space-y-5">
          <div className="space-y-3">
            <FeatureRow
              icon={<Github className="h-4 w-4 text-primary" />}
              title="Automatic Repository Import"
              description="Sync public and authorized private repos, PRs, commits, and issues."
            />
            <FeatureRow
              icon={<Layers className="h-4 w-4 text-primary" />}
              title="Repo-Linked Kanban Boards"
              description="Turn GitHub issues into tasks, assign teammates, and track deadlines."
            />
            <FeatureRow
              icon={<Users className="h-4 w-4 text-primary" />}
              title="Multi-Team Workspaces & Realtime"
              description="Role-based workspaces with instant updates across your team."
            />
          </div>

          {errorMessage && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errorMessage}
            </div>
          )}

          <Button className="w-full" size="lg" onClick={handleSignIn} disabled={loading}>
            <Github className="h-4 w-4" />
            {loading ? "Waiting for GitHub authorization..." : "Continue with GitHub"}
          </Button>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>PKCE S256 OAuth • OS Keychain Session Storage • Minimal Scopes</span>
          </div>
        </Card>
      </div>
    </div>
  );
}

function FeatureRow({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary">
        {icon}
      </div>
      <div>
        <p className="text-sm font-medium leading-tight">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
