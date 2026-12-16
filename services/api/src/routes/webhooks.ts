import { Hono } from "hono";
import type { AppBindings } from "../env.js";
import { verifyGitHubWebhookSignature } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { getSupabaseAdmin, recordActivity } from "../lib/supabase.js";

export const webhookRoutes = new Hono<AppBindings>();

/**
 * POST /api/webhooks/github
 * Verifies HMAC-SHA256 `X-Hub-Signature-256` signature and updates repositories, tasks, and workspace activity feeds.
 */
webhookRoutes.post("/github", async (c) => {
  const rawBody = await c.req.text();
  const signature = c.req.header("X-Hub-Signature-256");
  const eventType = c.req.header("X-GitHub-Event") ?? "unknown";
  const deliveryId = c.req.header("X-GitHub-Delivery") ?? crypto.randomUUID();

  const valid = await verifyGitHubWebhookSignature(
    rawBody,
    signature,
    c.env.GITHUB_WEBHOOK_SECRET
  );
  if (!valid) {
    throw new ApiError(401, "INVALID_WEBHOOK_SIGNATURE", "GitHub webhook signature mismatch");
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Malformed webhook JSON payload");
  }

  if (eventType === "ping") {
    return c.json({ ok: true, delivery_id: deliveryId, event: "ping" });
  }

  const repoPayload = payload.repository as
    | {
        id: number;
        full_name: string;
        description?: string | null;
        default_branch?: string;
        stargazers_count?: number;
        open_issues_count?: number;
        updated_at?: string;
      }
    | undefined;

  if (!repoPayload?.id) {
    return c.json({ ok: true, ignored: true, reason: "no_repository" });
  }

  const supabase = getSupabaseAdmin(c.env);
  const { data: repoRow } = await supabase
    .from("repositories")
    .select("id, full_name")
    .eq("github_repo_id", repoPayload.id)
    .maybeSingle();

  if (!repoRow) {
    return c.json({ ok: true, ignored: true, reason: "untracked_repository" });
  }

  // Update cached repository metadata
  await supabase
    .from("repositories")
    .update({
      description: repoPayload.description ?? undefined,
      default_branch: repoPayload.default_branch ?? undefined,
      stars_count: repoPayload.stargazers_count ?? undefined,
      open_issues_count: repoPayload.open_issues_count ?? undefined,
      github_updated_at: repoPayload.updated_at ?? new Date().toISOString(),
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", repoRow.id);

  // Find all workspaces connected to this repository
  const { data: connections } = await supabase
    .from("workspace_repositories")
    .select("workspace_id")
    .eq("repository_id", repoRow.id);

  const workspaceIds = (connections ?? []).map((row) => row.workspace_id as string);
  const senderLogin =
    (payload.sender as { login?: string } | undefined)?.login ?? "github";

  if (eventType === "pull_request") {
    const action = String(payload.action ?? "");
    const pr = payload.pull_request as
      | { number: number; title: string; merged?: boolean; html_url?: string }
      | undefined;

    if (pr && (action === "opened" || (action === "closed" && pr.merged))) {
      const activityType = action === "opened" ? "pr_opened" : "pr_merged";
      const verb = action === "opened" ? "opened" : "merged";
      await Promise.all(
        workspaceIds.map((workspaceId) =>
          recordActivity(supabase, {
            workspaceId,
            eventType: activityType,
            entityType: "pull_request",
            summary: `${senderLogin} ${verb} PR #${pr.number} "${pr.title}" in ${repoRow.full_name}`,
            metadata: {
              delivery_id: deliveryId,
              pr_number: pr.number,
              html_url: pr.html_url,
              repository: repoRow.full_name,
            },
          })
        )
      );
    }
  } else if (eventType === "issues") {
    const action = String(payload.action ?? "");
    const issue = payload.issue as
      | { number: number; title: string; state?: string; html_url?: string }
      | undefined;

    if (issue) {
      // Synchronize linked task status when a GitHub issue is closed or reopened
      if (action === "closed") {
        await supabase
          .from("tasks")
          .update({ status: "done", completed_at: new Date().toISOString() })
          .eq("repository_id", repoRow.id)
          .eq("github_issue_number", issue.number)
          .neq("status", "done");
      } else if (action === "reopened") {
        await supabase
          .from("tasks")
          .update({ status: "todo", completed_at: null })
          .eq("repository_id", repoRow.id)
          .eq("github_issue_number", issue.number)
          .eq("status", "done");
      }

      if (action === "opened") {
        await Promise.all(
          workspaceIds.map((workspaceId) =>
            recordActivity(supabase, {
              workspaceId,
              eventType: "issue_opened",
              entityType: "issue",
              summary: `${senderLogin} opened issue #${issue.number} "${issue.title}" in ${repoRow.full_name}`,
              metadata: {
                delivery_id: deliveryId,
                issue_number: issue.number,
                html_url: issue.html_url,
                repository: repoRow.full_name,
              },
            })
          )
        );
      }
    }
  }

  return c.json({ ok: true, delivery_id: deliveryId, event: eventType, workspaces_notified: workspaceIds.length });
});
