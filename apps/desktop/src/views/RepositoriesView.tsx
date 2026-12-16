import { formatRelativeTime } from "@gth/shared";
import type {
  CreateTaskInput,
  GitHubIssue,
  Repository,
  WorkspaceRepository,
} from "@gth/types";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ExternalLink,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Star,
  Unlink,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, Card, Input, Modal } from "@/components/ui/primitives";
import { api } from "@/lib/api";
import { openExternalUrl } from "@/lib/tauri";

interface RepositoriesViewProps {
  workspaceId: string;
  connectedRepos: WorkspaceRepository[];
  syncedRepos: Repository[];
  canConnect: boolean;
  canDisconnect: boolean;
  canCreateTask: boolean;
  onSyncGitHub: () => Promise<void>;
  onConnectRepo: (repoId: string, setupWebhook: boolean) => Promise<void>;
  onDisconnectRepo: (repoId: string) => Promise<void>;
  onCreateTaskFromIssue: (input: CreateTaskInput) => Promise<void>;
}

export function RepositoriesView({
  workspaceId,
  connectedRepos,
  syncedRepos,
  canConnect,
  canDisconnect,
  canCreateTask,
  onSyncGitHub,
  onConnectRepo,
  onDisconnectRepo,
  onCreateTaskFromIssue,
}: RepositoriesViewProps) {
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState("");
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [installWebhook, setInstallWebhook] = useState(true);
  const [selectedRepo, setSelectedRepo] = useState<Repository | null>(null);
  const [detailTab, setDetailTab] = useState<"issues" | "prs" | "commits" | "contributors">("issues");
  const [importingIssue, setImportingIssue] = useState<number | null>(null);

  const connectedIds = new Set(connectedRepos.map((wr) => wr.repository_id));

  const detailsQuery = useQuery({
    queryKey: ["repo-details", selectedRepo?.full_name, workspaceId],
    queryFn: () =>
      api.getRepositoryDetails(selectedRepo!.owner_login, selectedRepo!.name, workspaceId),
    enabled: Boolean(selectedRepo),
  });

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncGitHub();
    } finally {
      setSyncing(false);
    }
  };

  const handleImportIssue = async (issue: GitHubIssue) => {
    if (!selectedRepo) return;
    setImportingIssue(issue.number);
    try {
      await onCreateTaskFromIssue({
        workspace_id: workspaceId,
        repository_id: selectedRepo.id,
        title: issue.title,
        description: issue.body ?? `Imported from ${selectedRepo.full_name}#${issue.number}`,
        status: "todo",
        priority: "medium",
        github_issue_number: issue.number,
        github_issue_url: issue.html_url,
        label_ids: [],
      });
      await detailsQuery.refetch();
    } finally {
      setImportingIssue(null);
    }
  };

  const filteredConnected = connectedRepos.filter((wr) =>
    `${wr.repository.full_name} ${wr.repository.description ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  const availableToConnect = syncedRepos.filter(
    (r) =>
      !connectedIds.has(r.id) &&
      `${r.full_name} ${r.description ?? ""}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Repositories</h1>
          <p className="text-xs text-muted-foreground">
            Connect GitHub repositories, inspect PRs & commits, and convert issues into tasks.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleSync} disabled={syncing}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync GitHub"}
          </Button>
          {canConnect && (
            <Button size="sm" onClick={() => setConnectModalOpen(true)}>
              <Link2 className="h-3.5 w-3.5" /> Connect Repository
            </Button>
          )}
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Filter repositories..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-8"
        />
      </div>

      {filteredConnected.length === 0 ? (
        <Card className="py-12 text-center">
          <p className="text-sm font-medium">No repositories connected to this workspace</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Click &ldquo;Connect Repository&rdquo; to link any of your {syncedRepos.length} synced
            GitHub repositories.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredConnected.map((wr) => {
            const repo = wr.repository;
            return (
              <Card key={wr.id} className="flex flex-col justify-between p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRepo(repo)}
                      className="text-left font-mono text-sm font-semibold hover:text-primary"
                    >
                      {repo.full_name}
                    </button>
                    <div className="flex items-center gap-1.5">
                      {repo.is_private && (
                        <Badge>
                          <Lock className="h-3 w-3" /> Private
                        </Badge>
                      )}
                      {wr.webhook_id && (
                        <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                          Webhook Active
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {repo.description ?? "No description provided."}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    {repo.language && <span>{repo.language}</span>}
                    <span className="inline-flex items-center gap-1">
                      <Star className="h-3 w-3" /> {repo.stars_count}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <GitBranch className="h-3 w-3" /> {repo.default_branch}
                    </span>
                    <span>{repo.open_issues_count} issues</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setSelectedRepo(repo)}
                    >
                      Inspect
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Open on GitHub"
                      onClick={() => void openExternalUrl(repo.html_url)}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                    {canDisconnect && (
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Disconnect repository"
                        onClick={() => void onDisconnectRepo(repo.id)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Connect Repository Modal */}
      <Modal
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        title="Connect GitHub Repository"
        description="Choose a synced repository to link with this workspace."
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={installWebhook}
              onChange={(e) => setInstallWebhook(e.target.checked)}
            />
            Attempt to register GitHub webhook automatically for real-time PR &amp; issue sync
          </label>
          <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {availableToConnect.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">
                No additional repositories available. Try clicking Sync GitHub.
              </p>
            ) : (
              availableToConnect.map((repo) => (
                <div
                  key={repo.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium">{repo.full_name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {repo.language ?? "Unknown"} • {repo.is_private ? "Private" : "Public"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={async () => {
                      await onConnectRepo(repo.id, installWebhook);
                    }}
                  >
                    Connect
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Repository Details Modal (Issues, PRs, Commits, Contributors) */}
      <Modal
        open={Boolean(selectedRepo)}
        onClose={() => setSelectedRepo(null)}
        title={selectedRepo?.full_name ?? "Repository"}
        description={selectedRepo?.description ?? "Live GitHub development data"}
        maxWidthClass="max-w-3xl"
      >
        {selectedRepo && (
          <div className="space-y-4">
            <div className="flex gap-1 border-b border-border pb-2">
              {(
                [
                  ["issues", "Issues"],
                  ["prs", "Pull Requests"],
                  ["commits", "Recent Commits"],
                  ["contributors", "Contributors"],
                ] as const
              ).map(([tab, label]) => (
                <Button
                  key={tab}
                  size="sm"
                  variant={detailTab === tab ? "secondary" : "ghost"}
                  onClick={() => setDetailTab(tab)}
                >
                  {label}
                </Button>
              ))}
            </div>

            {detailsQuery.isLoading ? (
              <p className="py-10 text-center text-xs text-muted-foreground">
                Loading repository data from GitHub...
              </p>
            ) : detailsQuery.isError ? (
              <p className="py-10 text-center text-xs text-destructive">
                Failed to load repository details from GitHub.
              </p>
            ) : (
              <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
                {detailTab === "issues" &&
                  (detailsQuery.data?.issues.length ? (
                    detailsQuery.data.issues.map((issue) => (
                      <div
                        key={issue.number}
                        className="flex items-center justify-between gap-3 rounded-md border border-border p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            <span className="mr-1.5 font-mono text-xs text-muted-foreground">
                              #{issue.number}
                            </span>
                            {issue.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Opened by @{issue.author_login} • {formatRelativeTime(issue.created_at)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {issue.linked_task_id ? (
                            <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                              <Check className="h-3 w-3" /> Task Linked
                            </Badge>
                          ) : (
                            canCreateTask && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={importingIssue === issue.number}
                                onClick={() => void handleImportIssue(issue)}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                {importingIssue === issue.number ? "Creating..." : "Create Task"}
                              </Button>
                            )
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No open GitHub issues.
                    </p>
                  ))}

                {detailTab === "prs" &&
                  (detailsQuery.data?.pull_requests.length ? (
                    detailsQuery.data.pull_requests.map((pr) => (
                      <div
                        key={pr.number}
                        className="flex items-center justify-between gap-3 rounded-md border border-border p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            <GitPullRequest className="mr-1.5 inline h-3.5 w-3.5 text-primary" />
                            #{pr.number} {pr.title}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                            {pr.head_ref} → {pr.base_ref} • @{pr.author_login}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge className="capitalize">{pr.state}</Badge>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => void openExternalUrl(pr.html_url)}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No pull requests found.
                    </p>
                  ))}

                {detailTab === "commits" &&
                  (detailsQuery.data?.commits.length ? (
                    detailsQuery.data.commits.map((commit) => (
                      <div
                        key={commit.sha}
                        className="flex items-center justify-between gap-3 rounded-md border border-border p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            <GitCommit className="mr-1.5 inline h-3.5 w-3.5 text-muted-foreground" />
                            {commit.message}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {commit.author_name} • {formatRelativeTime(commit.date)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void openExternalUrl(commit.html_url)}
                          className="rounded bg-secondary px-2 py-0.5 font-mono text-xs text-primary hover:underline"
                        >
                          {commit.short_sha}
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No recent commits.
                    </p>
                  ))}

                {detailTab === "contributors" &&
                  (detailsQuery.data?.contributors.length ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {detailsQuery.data.contributors.map((u) => (
                        <div
                          key={u.login}
                          className="flex items-center justify-between rounded-md border border-border p-2.5"
                        >
                          <div className="flex items-center gap-2.5">
                            <Avatar src={u.avatar_url} name={u.login} size="sm" />
                            <span className="text-sm font-medium">@{u.login}</span>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {u.contributions} commits
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center py-8 text-xs text-muted-foreground">
                      <Users className="mb-1.5 h-5 w-5" />
                      No contributor data available.
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
