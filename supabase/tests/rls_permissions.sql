-- ============================================================================
-- Database Permission & Constraint Verification Tests
-- Run with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_permissions.sql
-- ============================================================================

begin;

-- 1. Seed three users: owner, developer, outsider
insert into public.profiles (id, github_id, username, display_name) values
  ('11111111-1111-1111-1111-111111111111', 1001, 'alice-owner', 'Alice Owner'),
  ('22222222-2222-2222-2222-222222222222', 1002, 'bob-dev', 'Bob Dev'),
  ('33333333-3333-3333-3333-333333333333', 1003, 'eve-outsider', 'Eve Outsider');

insert into public.workspaces (id, name, slug, created_by) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Core Team', 'core-team', '11111111-1111-1111-1111-111111111111');

insert into public.workspace_members (workspace_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'developer');

-- 2. Verify trigger blocks assigning task to outsider
do $$
begin
  begin
    insert into public.tasks (workspace_id, title, assignee_id, creator_id)
    values (
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'Should fail',
      '33333333-3333-3333-3333-333333333333',
      '11111111-1111-1111-1111-111111111111'
    );
    raise exception 'Expected assignee constraint failure did not occur';
  exception
    when check_violation then
      raise notice 'PASS: Non-member task assignee rejected by trigger';
  end;
end;
$$;

-- 3. Verify valid task creation succeeds
insert into public.tasks (id, workspace_id, title, assignee_id, creator_id) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Implement OAuth', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111');

-- 4. Verify RLS blocks outsider from reading workspace tasks
set local role authenticated;
set local "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333333333';

do $$
declare
  visible_count integer;
begin
  select count(*) into visible_count from public.tasks;
  if visible_count <> 0 then
    raise exception 'FAIL: Outsider saw % tasks', visible_count;
  end if;
  raise notice 'PASS: Outsider sees 0 tasks under RLS';
end;
$$;

-- 5. Verify developer can read tasks but cannot delete tasks
set local "request.jwt.claim.sub" = '22222222-2222-2222-2222-222222222222';

do $$
declare
  visible_count integer;
  deleted_count integer;
begin
  select count(*) into visible_count from public.tasks;
  if visible_count <> 1 then
    raise exception 'FAIL: Developer expected 1 task, saw %', visible_count;
  end if;

  delete from public.tasks where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  get diagnostics deleted_count = row_count;
  if deleted_count <> 0 then
    raise exception 'FAIL: Developer was able to delete a task';
  end if;
  raise notice 'PASS: Developer can read tasks and cannot delete them';
end;
$$;

rollback;
