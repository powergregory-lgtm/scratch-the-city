-- Scratch the City: READ-ONLY catalogue rollout snapshot.
-- Run once before the approved migration and again afterward, with app edits
-- paused. Compare counts, expected publication defaults, RLS and role grants.
-- No table rows, passwords, or function bodies are returned or changed.
-- A mismatch in a function fingerprint means review its live definition;
-- even a match is not proof of full Supabase integration.

with legacy_counts(table_name, row_count) as (
  select 'activities', count(*) from public.activities
  union all select 'badge_catalog', count(*) from public.badge_catalog
  union all select 'cities', count(*) from public.cities
  union all select 'community_post_comments', count(*) from public.community_post_comments
  union all select 'community_post_likes', count(*) from public.community_post_likes
  union all select 'community_posts', count(*) from public.community_posts
  union all select 'completions', count(*) from public.completions
  union all select 'conversations', count(*) from public.conversations
  union all select 'list_activities', count(*) from public.list_activities
  union all select 'messages', count(*) from public.messages
  union all select 'notifications', count(*) from public.notifications
  union all select 'point_transactions', count(*) from public.point_transactions
  union all select 'profile_follows', count(*) from public.profile_follows
  union all select 'profiles', count(*) from public.profiles
  union all select 'travel_plan_activities', count(*) from public.travel_plan_activities
  union all select 'travel_plan_areas', count(*) from public.travel_plan_areas
  union all select 'travel_plan_members', count(*) from public.travel_plan_members
  union all select 'travel_plans', count(*) from public.travel_plans
  union all select 'user_badges', count(*) from public.user_badges
  union all select 'user_lists', count(*) from public.user_lists
),
expected_foundation(table_name) as (
  values ('catalogue_admins'),
         ('catalogue_contributors'),
         ('catalogue_submissions'),
         ('catalogue_collections'),
         ('catalogue_collection_activities'),
         ('user_saved_cities'),
         ('user_city_visits'),
         ('user_saved_collections'),
         ('personal_experiences')
),
expected_functions(function_name, expected_body_md5) as (
  values ('complete_experience', '7c3c3f4fe94e6ff5afcb91814e2e7c10'),
         ('reveal_memory_reward', '8d7af1629955e2131facb08ce4a4d16d'),
         ('undo_experience_completion', '82b7b86190117ff3af6508ad84e087d0'),
         ('return_experience_to_list', 'dfa891c692cec344219b33830d92a262')
),
status_counts as (
  select
    coalesce(to_jsonb(a)->>'publication_status', 'legacy') as publication_status,
    coalesce(to_jsonb(a)->>'verification_status', 'legacy') as verification_status,
    count(*) as row_count
  from public.activities a
  group by 1, 2
),
function_checks as (
  select
    e.function_name,
    p.oid is not null as function_present,
    coalesce(md5(replace(p.prosrc, chr(13), '')) = e.expected_body_md5, false) as body_matches_tested_repo,
    p.prosecdef as security_definer,
    case when p.oid is not null then has_function_privilege('anon', p.oid, 'EXECUTE') end as anon_can_execute,
    case when p.oid is not null then has_function_privilege('authenticated', p.oid, 'EXECUTE') end as authenticated_can_execute
  from expected_functions e
  left join pg_catalog.pg_proc p on p.oid = to_regprocedure(format('public.%I(uuid)', e.function_name))
),
public_tables as (
  select c.oid, c.relname, c.relrowsecurity
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
),
report as (
  select 1 as step, 'Existing application row counts'::text as section,
    jsonb_object_agg(table_name, row_count order by table_name) as findings
  from legacy_counts

  union all

  select 2, 'New foundation tables present',
    jsonb_object_agg(e.table_name, t.oid is not null order by e.table_name)
  from expected_foundation e
  left join public_tables t on t.relname = e.table_name

  union all

  select 3, 'Experience publication and verification counts',
    coalesce(jsonb_agg(to_jsonb(s) order by s.publication_status, s.verification_status), '[]'::jsonb)
  from status_counts s

  union all

  select 4, 'Existing rewards and memory RPC compatibility',
    coalesce(jsonb_agg(to_jsonb(f) order by f.function_name), '[]'::jsonb)
  from function_checks f

  union all

  select 5, 'Database permission and migration checks',
    jsonb_build_object(
      'postgres_version', current_setting('server_version'),
      'public_tables_with_client_truncate', coalesce((
        select jsonb_agg(t.relname order by t.relname)
        from public_tables t
        where has_table_privilege('anon', t.oid, 'TRUNCATE')
           or has_table_privilege('authenticated', t.oid, 'TRUNCATE')
      ), '[]'::jsonb),
      'foundation_tables_without_rls', coalesce((
        select jsonb_agg(t.relname order by t.relname)
        from public_tables t join expected_foundation e on e.table_name = t.relname
        where not t.relrowsecurity
      ), '[]'::jsonb),
      'catalogue_completion_rpc_present', to_regprocedure('public.confirm_collection_completion(uuid)') is not null,
      'catalogue_reference_guard_present', to_regprocedure('public.require_published_activity_reference()') is not null
    )
)
select section, jsonb_pretty(findings) as findings
from report
order by step;
