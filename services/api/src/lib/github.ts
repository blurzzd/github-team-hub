import { withRetry } from "@gth/shared";
import type {
  GitHubCommitSummary,
  GitHubContributor,
  GitHubIssue,
  GitHubPullRequest,
} from "@gth/types";
import { ApiError } from "./errors.js";

const GITHUB_API_BASE = "https://api.github.com";

export interface GitHubUserProfile {
  id: number;
  login: string;
  name: string | null;
  email: string | null;
  avatar_url: string;
  bio: string | null;
  location: string | null;
  company: string | null;
}

export interface GitHubApiRepo {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  description: string | null;
  private: boolean;
  default_branch: string;
  language: string | null;
  stargazers_count: number;
  open_issues_count: number;
  html_url: string;
  updated_at: string;
  permissions?: {
    admin?: boolean;
    push?: boolean;
    pull?: boolean;
  };
}

export interface GitHubRateLimitInfo {
  remaining: number;
  limit: number;
  resetAt: number;
}

export class GitHubClient {
  public lastRateLimit: GitHubRateLimitInfo | null = null;

  constructor(private readonly accessToken: string) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<{ data: T; headers: Headers }> {
    return withRetry(
      async () => {
        const res = await fetch(`${GITHUB_API_BASE}${path}`, {
          ...init,
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${this.accessToken}`,
            "User-Agent": "GitHub-Team-Hub/1.0",
            "X-GitHub-Api-Version": "2022-11-28",
            ...(init.headers ?? {}),
          },
        });

        const remaining = Number(res.headers.get("X-RateLimit-Remaining") ?? "5000");
        const limit = Number(res.headers.get("X-RateLimit-Limit") ?? "5000");
        const resetAt = Number(res.headers.get("X-RateLimit-Reset") ?? "0");
        this.lastRateLimit = { remaining, limit, resetAt };

        if (res.status === 403 && remaining === 0) {
          throw new ApiError(429, "GITHUB_RATE_LIMIT", "GitHub API rate limit exceeded", {
            reset_at: resetAt,
          });
        }

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new ApiError(
            res.status === 401 ? 401 : 502,
            "GITHUB_API_ERROR",
            `GitHub API request failed (${res.status})`,
            errText.slice(0, 300)
          );
        }

        const data = (await res.json()) as T;
        return { data, headers: res.headers };
      },
      {
        maxAttempts: 3,
        baseDelayMs: 300,
        shouldRetry: (err) => !(err instanceof ApiError && (err.status === 401 || err.status === 429)),
      }
    );
  }

  async getAuthenticatedUser(): Promise<GitHubUserProfile> {
    const { data } = await this.request<GitHubUserProfile>("/user");
    if (!data.email) {
      try {
        const { data: emails } = await this.request<
          Array<{ email: string; primary: boolean; verified: boolean }>
        >("/user/emails");
        const primary = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified);
        if (primary) data.email = primary.email;
      } catch {
        // user:email scope may not be granted; continue gracefully
      }
    }
    return data;
  }

  /**
   * Fetches all accessible repositories (public & authorized private) using Link-header pagination.
   */
  async listAccessibleRepositories(maxPages = 5): Promise<GitHubApiRepo[]> {
    const repos: GitHubApiRepo[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const { data, headers } = await this.request<GitHubApiRepo[]>(
        `/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&direction=desc&per_page=100&page=${page}`
      );
      repos.push(...data);
      const linkHeader = headers.get("Link") ?? "";
      if (data.length < 100 || !linkHeader.includes('rel="next"')) {
        break;
      }
    }
    return repos;
  }

  async getRecentCommits(owner: string, repo: string, limit = 15): Promise<GitHubCommitSummary[]> {
    const { data } = await this.request<
      Array<{
        sha: string;
        html_url: string;
        commit: { message: string; author: { name: string; date: string } };
        author: { login: string; avatar_url: string } | null;
      }>
    >(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=${limit}`);

    return data.map((c) => ({
      sha: c.sha,
      short_sha: c.sha.slice(0, 7),
      message: c.commit.message.split("\n")[0] ?? c.commit.message,
      author_name: c.commit.author.name,
      author_login: c.author?.login ?? null,
      author_avatar: c.author?.avatar_url ?? null,
      date: c.commit.author.date,
      html_url: c.html_url,
    }));
  }

  async getContributors(owner: string, repo: string, limit = 20): Promise<GitHubContributor[]> {
    const { data } = await this.request<
      Array<{ login: string; avatar_url: string; contributions: number; html_url: string }>
    >(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contributors?per_page=${limit}`);

    return data.map((u) => ({
      login: u.login,
      avatar_url: u.avatar_url,
      contributions: u.contributions,
      html_url: u.html_url,
    }));
  }

  async getPullRequests(owner: string, repo: string, limit = 20): Promise<GitHubPullRequest[]> {
    const { data } = await this.request<
      Array<{
        number: number;
        title: string;
        state: "open" | "closed";
        draft: boolean;
        merged_at: string | null;
        user: { login: string; avatar_url: string } | null;
        html_url: string;
        created_at: string;
        updated_at: string;
        head: { ref: string };
        base: { ref: string };
      }>
    >(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=all&sort=updated&direction=desc&per_page=${limit}`
    );

    return data.map((pr) => ({
      number: pr.number,
      title: pr.title,
      state: pr.merged_at ? "merged" : pr.state,
      draft: Boolean(pr.draft),
      author_login: pr.user?.login ?? "unknown",
      author_avatar: pr.user?.avatar_url ?? null,
      html_url: pr.html_url,
      created_at: pr.created_at,
      updated_at: pr.updated_at,
      head_ref: pr.head.ref,
      base_ref: pr.base.ref,
    }));
  }

  async getIssues(owner: string, repo: string, limit = 30): Promise<GitHubIssue[]> {
    const { data } = await this.request<
      Array<{
        number: number;
        title: string;
        body: string | null;
        state: "open" | "closed";
        pull_request?: unknown;
        user: { login: string; avatar_url: string } | null;
        labels: Array<{ name: string; color: string }>;
        html_url: string;
        created_at: string;
        updated_at: string;
      }>
    >(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?state=open&sort=updated&direction=desc&per_page=${limit}`
    );

    return data
      .filter((item) => !item.pull_request)
      .map((issue) => ({
        number: issue.number,
        title: issue.title,
        body: issue.body,
        state: issue.state,
        author_login: issue.user?.login ?? "unknown",
        author_avatar: issue.user?.avatar_url ?? null,
        labels: issue.labels.map((l) => ({ name: l.name, color: l.color })),
        html_url: issue.html_url,
        created_at: issue.created_at,
        updated_at: issue.updated_at,
      }));
  }

  async createRepositoryWebhook(
    owner: string,
    repo: string,
    webhookUrl: string,
    secret: string
  ): Promise<number> {
    const { data } = await this.request<{ id: number }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/hooks`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "web",
          active: true,
          events: ["push", "issues", "pull_request", "repository"],
          config: {
            url: webhookUrl,
            content_type: "json",
            secret,
            insecure_ssl: "0",
          },
        }),
      }
    );
    return data.id;
  }

  /**
   * GraphQL query for batch open PR counts across repositories (minimizes REST requests).
   */
  async getOpenPrCountGraphQL(owner: string, repo: string): Promise<number> {
    const { data } = await this.request<{
      data?: { repository?: { pullRequests?: { totalCount: number } } };
    }>("/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query($owner: String!, $name: String!) {
          repository(owner: $owner, name: $name) {
            pullRequests(states: OPEN) { totalCount }
          }
        }`,
        variables: { owner, name: repo },
      }),
    });
    return data.data?.repository?.pullRequests?.totalCount ?? 0;
  }
}

export async function exchangeGitHubOAuthCode(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<{ access_token: string; scope: string; token_type: string }> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: params.clientId,
      client_secret: params.clientSecret,
      code: params.code,
      redirect_uri: params.redirectUri,
    }),
  });

  if (!res.ok) {
    throw new ApiError(502, "GITHUB_OAUTH_EXCHANGE_FAILED", "Failed to exchange GitHub OAuth code");
  }

  const data = (await res.json()) as {
    access_token?: string;
    scope?: string;
    token_type?: string;
    error?: string;
    error_description?: string;
  };

  if (!data.access_token || data.error) {
    throw new ApiError(
      400,
      "GITHUB_OAUTH_REJECTED",
      data.error_description ?? data.error ?? "GitHub rejected the OAuth code"
    );
  }

  return {
    access_token: data.access_token,
    scope: data.scope ?? "",
    token_type: data.token_type ?? "bearer",
  };
}
