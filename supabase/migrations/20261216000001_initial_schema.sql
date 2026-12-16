-- ============================================================================
-- Migration 001: Initial Relational Schema for GitHub Team Hub
-- ============================================================================

create extension if not exists "pgcrypto";

-- Enums
create type workspace_role as enum ('owner', 'admin', 'developer', 'viewer');
create type task_status as enum ('backlog', 'todo', 'in_progress', 'in_review', 'done');
create type task_priority as enum ('low', 'medium', 'high', 'urgent');
create type invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');
create type project_status as enum ('active', 'paused', 'completed', 'archived');

-- Reusable updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ============================================================================
-- 1. Profiles
-- ============================================================================
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  github_id bigint not null unique,
  username text not null unique,
  display_name text,
  email text,
  avatar_url text,
  bio text,
  location text,
  company text,
  theme_preference text not null default 'dark' check (theme_preference in ('dark', 'light', 'system')),
  notification_preferences jsonb not null default '{
    "desktop_enabled": true,
    "task_assigned": true,
    "task_comment": true,
    "deadline_approaching": true,
    "task_overdue": true,
    "repo_events": false
  }'::jsonb,
  last_active_at timestamptz default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 2. GitHub Accounts (encrypted OAuth tokens stored server-side only)
-- ============================================================================
create table public.github_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  github_user_id bigint not null,
  username text not null,
  avatar_url text,
  encrypted_access_token text not null,
  token_iv text not null,
  scopes text[] not null default '{}',
  is_primary boolean not null default true,
  connected_at timestamptz not null default timezone('utc', now()),
  last_synced_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, github_user_id)
);

create index idx_github_accounts_user_id on public.github_accounts(user_id);

create trigger trg_github_accounts_updated_at
  before update on public.github_accounts
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 3. OAuth States (PKCE + CSRF protection, short-lived, server-only)
-- ============================================================================
create table public.oauth_states (
  state text primary key,
  code_challenge text not null,
  code_challenge_method text not null check (code_challenge_method = 'S256'),
  redirect_uri text not null,
  user_id uuid references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_oauth_states_expires_at on public.oauth_states(expires_at);

-- ============================================================================
-- 4. Workspaces & Memberships
-- ============================================================================
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) >= 2 and char_length(name) <= 80),
  slug text not null unique,
  description text,
  avatar_url text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_workspaces_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();

create table public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role workspace_role not null default 'developer',
  joined_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (workspace_id, user_id)
);

create index idx_workspace_members_user_id on public.workspace_members(user_id);
create index idx_workspace_members_workspace_id on public.workspace_members(workspace_id);

create trigger trg_workspace_members_updated_at
  before update on public.workspace_members
  for each row execute function public.set_updated_at();

create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  email text,
  github_username text,
  role workspace_role not null default 'developer' check (role <> 'owner'),
  token_hash text not null unique,
  status invitation_status not null default 'pending',
  expires_at timestamptz not null,
  accepted_by uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  check (email is not null or github_username is not null)
);

create index idx_workspace_invitations_workspace on public.workspace_invitations(workspace_id);
create index idx_workspace_invitations_status on public.workspace_invitations(status, expires_at);

create trigger trg_workspace_invitations_updated_at
  before update on public.workspace_invitations
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. Repositories & Workspace Connections
-- ============================================================================
create table public.repositories (
  id uuid primary key default gen_random_uuid(),
  github_repo_id bigint not null unique,
  owner_login text not null,
  name text not null,
  full_name text not null unique,
  description text,
  is_private boolean not null default false,
  default_branch text not null default 'main',
  language text,
  stars_count integer not null default 0 check (stars_count >= 0),
  open_issues_count integer not null default 0 check (open_issues_count >= 0),
  open_prs_count integer not null default 0 check (open_prs_count >= 0),
  html_url text not null,
  etag text,
  github_updated_at timestamptz,
  last_synced_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index idx_repositories_owner_login on public.repositories(owner_login);
create index idx_repositories_github_updated_at on public.repositories(github_updated_at desc);

create trigger trg_repositories_updated_at
  before update on public.repositories
  for each row execute function public.set_updated_at();

create table public.user_repositories (
  user_id uuid not null references public.profiles(id) on delete cascade,
  repository_id uuid not null references public.repositories(id) on delete cascade,
  permission text not null default 'pull',
  synced_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, repository_id)
);

create table public.workspace_repositories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  repository_id uuid not null references public.repositories(id) on delete cascade,
  connected_by uuid not null references public.profiles(id) on delete restrict,
  webhook_id bigint,
  connected_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (workspace_id, repository_id)
);

create index idx_workspace_repositories_workspace on public.workspace_repositories(workspace_id);
create index idx_workspace_repositories_repo on public.workspace_repositories(repository_id);

create trigger trg_workspace_repositories_updated_at
  before update on public.workspace_repositories
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 6. Projects
-- ============================================================================
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) >= 2 and char_length(name) <= 100),
  description text,
  status project_status not null default 'active',
  color text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index idx_projects_workspace on public.projects(workspace_id);

create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  added_at timestamptz not null default timezone('utc', now()),
  primary key (project_id, user_id)
);

create table public.project_repositories (
  project_id uuid not null references public.projects(id) on delete cascade,
  repository_id uuid not null references public.repositories(id) on delete cascade,
  linked_at timestamptz not null default timezone('utc', now()),
  primary key (project_id, repository_id)
);

-- ============================================================================
-- 7. Tasks, Comments, and Labels
-- ============================================================================
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  repository_id uuid references public.repositories(id) on delete set null,
  title text not null check (char_length(trim(title)) >= 1 and char_length(title) <= 200),
  description text,
  status task_status not null default 'todo',
  priority task_priority not null default 'medium',
  position integer not null default 0 check (position >= 0),
  assignee_id uuid references public.profiles(id) on delete set null,
  creator_id uuid not null references public.profiles(id) on delete restrict,
  due_date timestamptz,
  github_issue_number integer check (github_issue_number is null or github_issue_number > 0),
  github_issue_url text,
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Prevent duplicate tasks linked to the same GitHub issue inside a workspace
create unique index uq_tasks_workspace_repo_issue
  on public.tasks(workspace_id, repository_id, github_issue_number)
  where repository_id is not null and github_issue_number is not null;

create index idx_tasks_workspace_status on public.tasks(workspace_id, status, position);
create index idx_tasks_assignee on public.tasks(assignee_id) where assignee_id is not null;
create index idx_tasks_creator on public.tasks(creator_id);
create index idx_tasks_due_date on public.tasks(due_date) where due_date is not null and status <> 'done';
create index idx_tasks_project on public.tasks(project_id) where project_id is not null;

create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- Database-level constraint: assignee MUST belong to the task's workspace
create or replace function public.enforce_task_assignee_workspace_member()
returns trigger
language plpgsql
as $$
begin
  if new.assignee_id is not null then
    if not exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = new.workspace_id
        and wm.user_id = new.assignee_id
    ) then
      raise exception 'Assignee % is not a member of workspace %', new.assignee_id, new.workspace_id
        using errcode = '23514';
    end if;
  end if;

  if new.project_id is not null then
    if not exists (
      select 1
      from public.projects p
      where p.id = new.project_id
        and p.workspace_id = new.workspace_id
    ) then
      raise exception 'Project % does not belong to workspace %', new.project_id, new.workspace_id
        using errcode = '23514';
    end if;
  end if;

  if new.status = 'done' and new.completed_at is null then
    new.completed_at = timezone('utc', now());
  elsif new.status <> 'done' then
    new.completed_at = null;
  end if;

  return new;
end;
$$;

create trigger trg_tasks_enforce_integrity
  before insert or update on public.tasks
  for each row execute function public.enforce_task_assignee_workspace_member();

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) >= 1 and char_length(body) <= 5000),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index idx_task_comments_task_id on public.task_comments(task_id, created_at);

create trigger trg_task_comments_updated_at
  before update on public.task_comments
  for each row execute function public.set_updated_at();

create table public.task_labels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) >= 1 and char_length(name) <= 40),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (workspace_id, name)
);

create trigger trg_task_labels_updated_at
  before update on public.task_labels
  for each row execute function public.set_updated_at();

create table public.task_label_assignments (
  task_id uuid not null references public.tasks(id) on delete cascade,
  label_id uuid not null references public.task_labels(id) on delete cascade,
  assigned_at timestamptz not null default timezone('utc', now()),
  primary key (task_id, label_id)
);

-- ============================================================================
-- 8. Activity Events, Notifications, and Audit Logs
-- ============================================================================
create table public.activity_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  event_type text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_activity_events_workspace on public.activity_events(workspace_id, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link_entity_type text,
  link_entity_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_notifications_user_unread on public.notifications(user_id, is_read, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  ip_address text,
  user_agent text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_audit_logs_workspace on public.audit_logs(workspace_id, created_at desc);
