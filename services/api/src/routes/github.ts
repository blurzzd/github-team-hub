import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import type { AppBindings } from "../env.js";
import { decryptSecret } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { GitHubClient } from "../lib/github.js";
import { getSupabaseAdmin } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";

export const githubRoutes = new Hono<AppBindings>();
githubRoutes.use("*", requireAuth);

/**
 * Helper: retrieve decrypted primary GitHub access token for a user.
 */
export async function getUserGitHubToken(
  supabase: SupabaseClient,
  userId: string,
  encryptionKey: string
): Promise<string> {
  const { data: account } = await supabase
    .from("github_accounts")
    .select("encrypted_access_token, token_iv")
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!account) {
    throw new ApiError(400, "GITHUB_NOT_CONNECTED", "No connected GitHub account found");
  }

  return decryptSecret(account.encrypted_access_token, account.token_iv, encryptionKey);
}

/**
 * Imports/updates all accessible repositories for a user from GitHub into Supabase.
 */
export async function syncUserRepositories(
  supabase: SupabaseClient,
  userId: string,
  accessToken: string
): Promise<{ synced_count: number; rate_limit: unknown }> {
  const gh = new GitHubClient(accessToken);
  const repos = await gh.listAccessibleRepositories(5);
  const nowIso = new Date().toISOString();

  if (repos.length > 0) {
    const upsertRows = repos.map((repo) => ({
      github_repo_id: repo.id,
      owner_login: repo.owner.login,
      name: repo.name,
      full_name: repo.full_name,
      description: repo.description,
      is_private: repo.private,
      default_branch: repo.default_branch,
      language: repo.language,
      stars_count: repo.stargazers_count,
      open_issues_count: repo.open_issues_count,
      html_url: repo.html_url,
      github_updated_at: repo.updated_at,
      last_synced_at: nowIso,
    }));

    const { data: savedRepos, error } = await supabase
      .from("repositories")
      .upsert(upsertRows, { onConflict: "github_repo_id" })
      .select("id, github_repo_id");

    if (error) {
      throw new ApiError(500, "REPO_SYNC_FAILED", "Failed to save imported repositories");
    }

    const idByGithubId = new Map<number, string>(
      (savedRepos ?? []).map((r) => [r.github_repo_id as number, r.id as string])
    );

    const userRepoRows = repos
      .map((r) => {
        const repoId = idByGithubId.get(r.id);
        if (!repoId) return null;
        const permission = r.permissions?.admin
          ? "admin"
          : r.permissions?.push
            ? "push"
            : "pull";
        return {
          user_id: userId,
          repository_id: repoId,
          permission,
          synced_at: nowIso,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

    if (userRepoRows.length > 0) {
      await supabase
        .from("user_repositories")
        .upsert(userRepoRows, { onConflict: "user_id,repository_id" });
    }
  }

  await supabase
    .from("github_accounts")
    .update({ last_synced_at: nowIso })
    .eq("user_id", userId)
    .eq("is_primary", true);

  return {
    synced_count: repos.length,
    rate_limit: gh.lastRateLimit,
  };
}

/**
 * GET /api/github/repositories
 * Returns all repositories imported for the authenticated user.
 */
githubRoutes.get("/repositories", async (c) => {
  const userId = c.get("userId");
  const supabase = getSupabaseAdmin(c.env);
  const query = c.req.query("q")?.trim().toLowerCase() ?? "";

  const { data, error } = await supabase
    .from("user_repositories")
    .select("permission, synced_at, repository:repositories(*)")
    .eq("user_id", userId);

  if (error) {
    throw new ApiError(500, "REPO_FETCH_FAILED", "Failed to load imported repositories");
  }

  let repos = (data ?? [])
    .map((row) => {
      const repo = Array.isArray(row.repository) ? row.repository[0] : row.repository;
      return repo && typeof repo === "object" ? (repo as Record<string, unknown>) : null;
    })
    .filter((r): r is Record<string, unknown> => r !== null);

  if (query) {
    repos = repos.filter((r) => {
      const fullName = String(r.full_name ?? "").toLowerCase();
      const desc = String(r.description ?? "").toLowerCase();
      return fullName.includes(query) || desc.includes(query);
    });
  }

  repos.sort((a, b) =>
    String(b.github_updated_at ?? "").localeCompare(String(a.github_updated_at ?? ""))
  );

  return c.json({ repositories: repos });
});

/**
 * POST /api/github/sync
 * Explicitly synchronizes the user's accessible GitHub repositories.
 */
githubRoutes.post(
  "/sync",
  rateLimit({ keyPrefix: "github-sync", maxRequests: 10, windowSeconds: 60 }),
  async (c) => {
    const userId = c.get("userId");
    const supabase = getSupabaseAdmin(c.env);
    const token = await getUserGitHubToken(supabase, userId, c.env.TOKEN_ENCRYPTION_KEY);
    const result = await syncUserRepositories(supabase, userId, token);
    return c.json(result);
  }
);

/**
 * GET /api/github/repositories/:owner/:repo/details
 * Fetches commits, contributors, PRs, and open issues (with linked task indicators) for a repository.
 */
githubRoutes.get("/repositories/:owner/:repo/details", async (c) => {
  const userId = c.get("userId");
  const owner = c.req.param("owner");
  const repo = c.req.param("repo");
  const workspaceId = c.req.query("workspace_id");
  const supabase = getSupabaseAdmin(c.env);

  const { data: repoRow } = await supabase
    .from("repositories")
    .select("*")
    .eq("full_name", `${owner}/${repo}`)
    .maybeSingle();

  if (!repoRow) {
    throw new ApiError(404, "REPOSITORY_NOT_FOUND", "Repository not found in synced catalog");
  }

  const token = await getUserGitHubToken(supabase, userId, c.env.TOKEN_ENCRYPTION_KEY);
  const gh = new GitHubClient(token);

  const [commits, contributors, pullRequests, issues] = await Promise.all([
    gh.getRecentCommits(owner, repo, 15).catch(() => []),
    gh.getContributors(owner, repo, 15).catch(() => []),
    gh.getPullRequests(owner, repo, 20).catch(() => []),
    gh.getIssues(owner, repo, 30).catch(() => []),
  ]);

  // Annotate GitHub issues with already-linked tasks in this workspace to avoid duplicates
  const linkedByNumber = new Map<number, string>();
  if (workspaceId) {
    const { data: linkedTasks } = await supabase
      .from("tasks")
      .select("id, github_issue_number")
      .eq("workspace_id", workspaceId)
      .eq("repository_id", repoRow.id)
      .not("github_issue_number", "is", null);

    for (const t of linkedTasks ?? []) {
      if (typeof t.github_issue_number === "number") {
        linkedByNumber.set(t.github_issue_number, t.id as string);
      }
    }
  }

  const openPrsCount = pullRequests.filter((pr) => pr.state === "open").length;
  c.executionCtx.waitUntil(
    Promise.resolve(
      supabase
        .from("repositories")
        .update({ open_prs_count: openPrsCount, last_synced_at: new Date().toISOString() })
        .eq("id", repoRow.id)
    ).then(() => undefined)
  );

  return c.json({
    repository: { ...repoRow, open_prs_count: openPrsCount },
    commits,
    contributors,
    pull_requests: pullRequests,
    issues: issues.map((issue) => ({
      ...issue,
      linked_task_id: linkedByNumber.get(issue.number) ?? null,
    })),
  });
});
