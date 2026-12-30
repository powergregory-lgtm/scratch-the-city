-- Scratch the City: second, targeted client permission maintenance.
-- Owner approval required; changes privileges on the main database.
-- The first fix was verified on seven tables. The follow-up report identified
-- the 13 remaining tables below with unnecessary client TRUNCATE privileges.
-- This does NOT execute TRUNCATE or DELETE, modify data, or change normal
-- SELECT/INSERT/UPDATE/DELETE grants.

begin;

revoke truncate on table
  public.badge_catalog,
  public.community_post_comments,
  public.community_post_likes,
  public.conversations,
  public.messages,
  public.notifications,
  public.point_transactions,
  public.profile_follows,
  public.profiles,
  public.travel_plan_areas,
  public.travel_plan_members,
  public.travel_plans,
  public.user_badges
from public, anon, authenticated;

-- Require all 20 confirmed application tables to be protected. If any
-- permission is inherited and remains effective, abort rather than silently
-- claiming success or revoking an unrelated role.
do $check$
begin
  if exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join pg_catalog.pg_roles r
    where n.nspname = 'public'
      and c.relname in (
        'activities', 'badge_catalog', 'cities', 'community_post_comments',
        'community_post_likes', 'community_posts', 'completions', 'conversations',
        'list_activities', 'messages', 'notifications', 'point_transactions',
        'profile_follows', 'profiles', 'travel_plan_activities', 'travel_plan_areas',
        'travel_plan_members', 'travel_plans', 'user_badges', 'user_lists'
      )
      and r.rolname in ('anon', 'authenticated')
      and has_table_privilege(r.oid, c.oid, 'TRUNCATE')
  ) then
    raise exception 'A client role still inherits TRUNCATE access; review grants before continuing.';
  end if;
end;
$check$;

commit;

-- Read-only verification and default-privilege inventory. Default grants
-- are deliberately not changed here: inspect the creator roles and scope first.
with current_permissions as (
  select
    c.relname as table_name,
    has_table_privilege('anon', c.oid, 'TRUNCATE') as anon_can_truncate,
    has_table_privilege('authenticated', c.oid, 'TRUNCATE') as authenticated_can_truncate
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
),
default_truncate_grants as (
  select
    pg_get_userbyid(d.defaclrole) as creator_role,
    case when d.defaclnamespace = 0 then 'global'
         else n.nspname end as grant_scope,
    case when a.grantee = 0 then 'PUBLIC'
         else pg_get_userbyid(a.grantee) end as grantee,
    a.privilege_type
  from pg_catalog.pg_default_acl d
  left join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
  cross join lateral aclexplode(d.defaclacl) a
  where d.defaclobjtype = 'r'
    and (d.defaclnamespace = 0 or n.nspname = 'public')
    and a.privilege_type = 'TRUNCATE'
),
report as (
  select 1 as step, 'Current public table permissions'::text as section,
    coalesce(jsonb_agg(to_jsonb(p) order by p.table_name), '[]'::jsonb) as findings
  from current_permissions p
  union all
  select 2, 'Default TRUNCATE grants (metadata only)',
    coalesce(jsonb_agg(to_jsonb(d) order by d.creator_role, d.grant_scope, d.grantee), '[]'::jsonb)
  from default_truncate_grants d
)
select section, jsonb_pretty(findings) as findings
from report
order by step;
