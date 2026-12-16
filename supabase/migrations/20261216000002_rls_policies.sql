-- ============================================================================
-- Migration 002: Row Level Security (RLS) & Role-Based Access Control
-- ============================================================================

-- Helper: extract authenticated user UUID from Supabase JWT (`sub` claim)
create or replace function public.current_user_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

-- Helper: check if current user is a member of a workspace
create or replace function public.is_workspace_member(ws_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = ws_id
      and wm.user_id = public.current_user_id()
  );
$$;

-- Helper: check if current user holds one of the allowed roles in a workspace
create or replace function public.has_workspace_role(ws_id uuid, allowed_roles workspace_role[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = ws_id
      and wm.user_id = public.current_user_id()
      and wm.role = any(allowed_roles)
  );
$$;

-- Enable RLS on all tables
alter table public.profiles enable row level security;
alter table public.github_accounts enable row level security;
alter table public.oauth_states enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invitations enable row level security;
alter table public.repositories enable row level security;
alter table public.user_repositories enable row level security;
alter table public.workspace_repositories enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_repositories enable row level security;
alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_labels enable row level security;
alter table public.task_label_assignments enable row level security;
alter table public.activity_events enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- ============================================================================
-- Profiles: users can view themselves and teammates in shared workspaces
-- ============================================================================
create policy "profiles_select_self_or_teammates" on public.profiles
  for select using (
    id = public.current_user_id()
    or exists (
      select 1
      from public.workspace_members wm1
      join public.workspace_members wm2 on wm1.workspace_id = wm2.workspace_id
      where wm1.user_id = public.current_user_id()
        and wm2.user_id = profiles.id
    )
  );

create policy "profiles_update_self" on public.profiles
  for update using (id = public.current_user_id())
  with check (id = public.current_user_id());

-- ============================================================================
-- GitHub Accounts & OAuth States: never directly readable by clients
-- (Service role in Cloudflare Workers manages encrypted tokens)
-- ============================================================================
create policy "github_accounts_deny_client" on public.github_accounts
  for all using (false);

create policy "oauth_states_deny_client" on public.oauth_states
  for all using (false);

-- ============================================================================
-- Workspaces
-- ============================================================================
create policy "workspaces_select_member" on public.workspaces
  for select using (public.is_workspace_member(id));

create policy "workspaces_insert_authenticated" on public.workspaces
  for insert with check (created_by = public.current_user_id());

create policy "workspaces_update_admin" on public.workspaces
  for update using (public.has_workspace_role(id, array['owner', 'admin']::workspace_role[]))
  with check (public.has_workspace_role(id, array['owner', 'admin']::workspace_role[]));

create policy "workspaces_delete_owner" on public.workspaces
  for delete using (public.has_workspace_role(id, array['owner']::workspace_role[]));

-- ============================================================================
-- Workspace Members
-- ============================================================================
create policy "workspace_members_select_member" on public.workspace_members
  for select using (public.is_workspace_member(workspace_id));

create policy "workspace_members_manage_admin" on public.workspace_members
  for all using (public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[]))
  with check (public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[]));

-- ============================================================================
-- Workspace Invitations
-- ============================================================================
create policy "workspace_invitations_select_admin" on public.workspace_invitations
  for select using (public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[]));

create policy "workspace_invitations_manage_admin" on public.workspace_invitations
  for all using (public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[]))
  with check (public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[]));

-- ============================================================================
-- Repositories & Workspace Repositories
-- ============================================================================
create policy "repositories_select_authorized" on public.repositories
  for select using (
    exists (
      select 1 from public.user_repositories ur
      where ur.repository_id = repositories.id
        and ur.user_id = public.current_user_id()
    )
    or exists (
      select 1 from public.workspace_repositories wr
      where wr.repository_id = repositories.id
        and public.is_workspace_member(wr.workspace_id)
    )
  );

create policy "user_repositories_select_self" on public.user_repositories
  for select using (user_id = public.current_user_id());

create policy "workspace_repositories_select_member" on public.workspace_repositories
  for select using (public.is_workspace_member(workspace_id));

create policy "workspace_repositories_insert_dev" on public.workspace_repositories
  for insert with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin', 'developer']::workspace_role[])
    and connected_by = public.current_user_id()
  );

create policy "workspace_repositories_delete_admin" on public.workspace_repositories
  for delete using (
    public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[])
  );

-- ============================================================================
-- Projects
-- ============================================================================
create policy "projects_select_member" on public.projects
  for select using (public.is_workspace_member(workspace_id));

create policy "projects_insert_dev" on public.projects
  for insert with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin', 'developer']::workspace_role[])
    and created_by = public.current_user_id()
  );

create policy "projects_update_dev" on public.projects
  for update using (
    public.has_workspace_role(workspace_id, array['owner', 'admin', 'developer']::workspace_role[])
  );

create policy "projects_delete_admin" on public.projects
  for delete using (
    public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[])
  );

create policy "project_members_select_member" on public.project_members
  for select using (
    exists (
      select 1 from public.projects p
      where p.id = project_members.project_id
        and public.is_workspace_member(p.workspace_id)
    )
  );

create policy "project_repositories_select_member" on public.project_repositories
  for select using (
    exists (
      select 1 from public.projects p
      where p.id = project_repositories.project_id
        and public.is_workspace_member(p.workspace_id)
    )
  );

-- ============================================================================
-- Tasks, Comments, Labels
-- ============================================================================
create policy "tasks_select_member" on public.tasks
  for select using (public.is_workspace_member(workspace_id));

create policy "tasks_insert_dev" on public.tasks
  for insert with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin', 'developer']::workspace_role[])
    and creator_id = public.current_user_id()
  );

create policy "tasks_update_dev" on public.tasks
  for update using (
    public.has_workspace_role(workspace_id, array['owner', 'admin', 'developer']::workspace_role[])
  )
  with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin', 'developer']::workspace_role[])
  );

create policy "tasks_delete_admin" on public.tasks
  for delete using (
    public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[])
  );

create policy "task_comments_select_member" on public.task_comments
  for select using (
    exists (
      select 1 from public.tasks t
      where t.id = task_comments.task_id
        and public.is_workspace_member(t.workspace_id)
    )
  );

create policy "task_comments_insert_member" on public.task_comments
  for insert with check (
    author_id = public.current_user_id()
    and exists (
      select 1 from public.tasks t
      where t.id = task_comments.task_id
        and public.is_workspace_member(t.workspace_id)
    )
  );

create policy "task_comments_delete_author_or_admin" on public.task_comments
  for delete using (
    author_id = public.current_user_id()
    or exists (
      select 1 from public.tasks t
      where t.id = task_comments.task_id
        and public.has_workspace_role(t.workspace_id, array['owner', 'admin']::workspace_role[])
    )
  );

create policy "task_labels_select_member" on public.task_labels
  for select using (public.is_workspace_member(workspace_id));

create policy "task_labels_manage_dev" on public.task_labels
  for all using (
    public.has_workspace_role(workspace_id, array['owner', 'admin', 'developer']::workspace_role[])
  );

create policy "task_label_assignments_select_member" on public.task_label_assignments
  for select using (
    exists (
      select 1 from public.tasks t
      where t.id = task_label_assignments.task_id
        and public.is_workspace_member(t.workspace_id)
    )
  );

-- ============================================================================
-- Activity Events, Notifications, Audit Logs
-- ============================================================================
create policy "activity_events_select_member" on public.activity_events
  for select using (public.is_workspace_member(workspace_id));

create policy "notifications_select_self" on public.notifications
  for select using (user_id = public.current_user_id());

create policy "notifications_update_self" on public.notifications
  for update using (user_id = public.current_user_id())
  with check (user_id = public.current_user_id());

create policy "audit_logs_select_admin" on public.audit_logs
  for select using (
    workspace_id is not null
    and public.has_workspace_role(workspace_id, array['owner', 'admin']::workspace_role[])
  );
