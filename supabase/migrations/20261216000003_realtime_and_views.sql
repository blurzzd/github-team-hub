-- ============================================================================
-- Migration 003: Supabase Realtime Publication & Dashboard Summary Function
-- ============================================================================

-- Enable full replica identity for realtime diffing on collaborative tables
alter table public.tasks replica identity full;
alter table public.task_comments replica identity full;
alter table public.workspace_members replica identity full;
alter table public.activity_events replica identity full;
alter table public.notifications replica identity full;
alter table public.projects replica identity full;
alter table public.workspace_repositories replica identity full;

-- Add tables to the default supabase_realtime publication if it exists
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.tasks,
      public.task_comments,
      public.workspace_members,
      public.activity_events,
      public.notifications,
      public.projects,
      public.workspace_repositories;
  end if;
end
$$;

-- Helper RPC: workspace dashboard summary for a given user
create or replace function public.get_workspace_dashboard_stats(
  p_workspace_id uuid,
  p_user_id uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'assigned_to_me', (
      select count(*) from public.tasks
      where workspace_id = p_workspace_id and assignee_id = p_user_id and status <> 'done'
    ),
    'completed_total', (
      select count(*) from public.tasks
      where workspace_id = p_workspace_id and status = 'done'
    ),
    'in_progress', (
      select count(*) from public.tasks
      where workspace_id = p_workspace_id and status = 'in_progress'
    ),
    'overdue', (
      select count(*) from public.tasks
      where workspace_id = p_workspace_id
        and status <> 'done'
        and due_date is not null
        and due_date < timezone('utc', now())
    ),
    'total_repositories', (
      select count(*) from public.workspace_repositories
      where workspace_id = p_workspace_id
    ),
    'total_members', (
      select count(*) from public.workspace_members
      where workspace_id = p_workspace_id
    )
  );
$$;
