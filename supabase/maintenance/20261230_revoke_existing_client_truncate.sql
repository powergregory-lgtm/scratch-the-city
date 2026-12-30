-- Scratch the City: targeted permission maintenance.
-- This changes database access privileges, not table contents.
-- Only run after the project owner approves the change on the main project.
-- Removes the bulk table-removal privilege from ordinary client roles on
-- the seven existing tables confirmed by the 2026-12-30 preflight.
-- Does NOT execute TRUNCATE, DELETE, or change normal SELECT/INSERT/UPDATE/DELETE grants.
-- If the privilege remains through role inheritance, the check aborts this
-- transaction rather than silently claiming success.

begin;

revoke truncate on table
  public.activities,
  public.cities,
  public.community_posts,
  public.completions,
  public.list_activities,
  public.travel_plan_activities,
  public.user_lists
from public, anon, authenticated;

do $check$
begin
  if exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join pg_catalog.pg_roles r
    where n.nspname = 'public'
      and c.relname in (
        'activities', 'cities', 'community_posts', 'completions',
        'list_activities', 'travel_plan_activities', 'user_lists'
      )
      and r.rolname in ('anon', 'authenticated')
      and has_table_privilege(r.oid, c.oid, 'TRUNCATE')
  ) then
    raise exception 'A client role still inherits TRUNCATE access; review grants before continuing.';
  end if;
end;
$check$;

commit;

-- Read-only follow-up: verify those seven tables and inventory the remaining
-- public tables. This reports permissions, not any stored user data.
select
  c.relname as table_name,
  has_table_privilege('anon', c.oid, 'TRUNCATE') as anon_can_truncate,
  has_table_privilege('authenticated', c.oid, 'TRUNCATE') as authenticated_can_truncate,
  c.relname in (
    'activities', 'cities', 'community_posts', 'completions',
    'list_activities', 'travel_plan_activities', 'user_lists'
  ) as included_in_this_fix
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
order by c.relname;
