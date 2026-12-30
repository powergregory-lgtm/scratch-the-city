-- Scratch the City: prevent recurrence on new project-created tables.
-- Owner approval required. This changes default access privileges only for
-- tables that postgres creates in the public schema in the future.
-- The founder has verified the existing 20 application tables are protected.
-- Do NOT change the Supabase-managed supabase_admin role's defaults.
-- No existing table data or ordinary application privileges are changed.

begin;

alter default privileges for role postgres in schema public
  revoke truncate on tables from anon, authenticated;

do $check$
begin
  if exists (
    select 1
    from pg_catalog.pg_default_acl d
    join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
    cross join lateral aclexplode(d.defaclacl) a
    join pg_catalog.pg_roles grantee on grantee.oid = a.grantee
    where n.nspname = 'public'
      and pg_get_userbyid(d.defaclrole) = 'postgres'
      and d.defaclobjtype = 'r'
      and grantee.rolname in ('anon', 'authenticated')
      and a.privilege_type = 'TRUNCATE'
  ) then
    raise exception 'Unexpected project default TRUNCATE grant remains; review before continuing.';
  end if;
end;
$check$;

commit;

-- Read-only verification and next catalogue compatibility inspection.
-- This returns metadata only, not member records, credentials, or function bodies.
-- The managed role may still appear in the default grant report; expected.

with default_grants as (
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
catalogue_policies as (
  select tablename, policyname, permissive, roles, cmd, qual, with_check
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename in (
      'cities', 'activities', 'user_lists', 'list_activities',
      'completions', 'community_posts', 'travel_plan_activities'
    )
),
completion_keys as (
  select k.conname as name, pg_get_constraintdef(k.oid, true) as definition
  from pg_catalog.pg_constraint k
  where k.conrelid = to_regclass('public.completions')
    and k.contype in ('p', 'u')
),
completion_functions as (
  select
    p.proname as name,
    pg_get_function_identity_arguments(p.oid) as arguments,
    p.prosecdef as security_definer,
    has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'complete_experience'
),
report as (
  select 1 as step, 'Remaining default TRUNCATE grants'::text as section,
    coalesce(jsonb_agg(to_jsonb(d) order by d.creator_role, d.grant_scope, d.grantee), '[]'::jsonb) as findings
  from default_grants d
  union all
  select 2, 'Existing catalogue-related row security policies',
    coalesce(jsonb_agg(to_jsonb(p) order by p.tablename, p.policyname), '[]'::jsonb)
  from catalogue_policies p
  union all
  select 3, 'Completion identity constraints',
    coalesce(jsonb_agg(to_jsonb(k) order by k.name), '[]'::jsonb)
  from completion_keys k
  union all
  select 4, 'Existing completion function metadata',
    coalesce(jsonb_agg(to_jsonb(f) order by f.name, f.arguments), '[]'::jsonb)
  from completion_functions f
)
select section, jsonb_pretty(findings) as findings
from report
order by step;
