# Database Architecture

Migrations live in `supabase/migrations/`:

1. `20261216000001_initial_schema.sql`: Core relational schema, UUID primary keys, foreign keys, check constraints, indexes, `updated_at` triggers, and the `enforce_task_assignee_workspace_member()` integrity trigger.
2. `20261216000002_rls_policies.sql`: Row Level Security policies across all 19 tables using `public.current_user_id()`, `public.is_workspace_member(ws_id)`, and `public.has_workspace_role(ws_id, roles)`.
3. `20261216000003_realtime_and_views.sql`: Full replica identity and `supabase_realtime` publication registration for collaborative tables, plus `get_workspace_dashboard_stats`.

## Core Tables

| Table | Purpose |
|---|---|
| `profiles` | Developer profiles synced from GitHub + theme & notification preferences |
| `github_accounts` | AES-256-GCM encrypted GitHub OAuth tokens (denied to client roles via RLS) |
| `oauth_states` | Short-lived PKCE S256 + CSRF state rows (denied to client roles via RLS) |
| `workspaces` | Team workspaces |
| `workspace_members` | Membership join table with `owner \| admin \| developer \| viewer` role |
| `workspace_invitations` | SHA-256 hashed single-use invite tokens with 7-day expiration |
| `repositories` / `user_repositories` / `workspace_repositories` | Synced GitHub repository metadata and workspace links |
| `projects` / `project_members` / `project_repositories` | Project grouping and progress tracking |
| `tasks` / `task_comments` / `task_labels` / `task_label_assignments` | Repo-linked Kanban tasks with unique `(workspace_id, repository_id, github_issue_number)` index |
| `activity_events` | Chronological workspace collaboration feed |
| `notifications` | User-scoped in-app & desktop notification records |
| `audit_logs` | Immutable security audit log for sensitive actions |
