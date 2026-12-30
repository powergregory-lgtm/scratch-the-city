-- Read-only pre/postflight for official city membership and city completion.
-- Use in the owner's main Supabase SQL Editor with application edits paused.
-- Returns counts, schema/permission metadata, and public city names only.
-- No main database writes, secrets, user records, or private goal content.

with activity_summary as (
  select count(*) as all_activities,
    count(*) filter (where publication_status='published') as published_activities,
    count(distinct city_id) filter (where publication_status='published') as published_cities,
    count(*) filter (where publication_status='draft') as draft_activities,
    count(*) filter (where publication_status='archived') as archived_activities,
    count(*) filter (where (to_jsonb(a)->>'is_official_city_list')::boolean is true) as official_flags,
    count(*) filter (where publication_status='published'
      and (to_jsonb(a)->>'is_official_city_list')::boolean is true) as official_published
  from public.activities a
),
objects as (
  select
    to_regclass('public.user_city_completions')::oid as achievement_oid,
    to_regprocedure('public.confirm_city_completion(uuid)')::oid as rpc_oid,
    exists (select 1 from information_schema.columns where table_schema='public'
      and table_name='activities' and column_name='is_official_city_list') as membership_column
)
select 'Existing application row counts' as section,
       jsonb_build_object(
         'cities',(select count(*) from public.cities),
         'activities',(select count(*) from public.activities),
         'profiles',(select count(*) from public.profiles),
         'user_lists',(select count(*) from public.user_lists),
         'list_activities',(select count(*) from public.list_activities),
         'completions',(select count(*) from public.completions),
         'community_posts',(select count(*) from public.community_posts),
         'community_post_likes',(select count(*) from public.community_post_likes),
         'community_post_comments',(select count(*) from public.community_post_comments),
         'notifications',(select count(*) from public.notifications),
         'messages',(select count(*) from public.messages),
         'conversations',(select count(*) from public.conversations),
         'profile_follows',(select count(*) from public.profile_follows),
         'point_transactions',(select count(*) from public.point_transactions),
         'user_badges',(select count(*) from public.user_badges),
         'badge_catalog',(select count(*) from public.badge_catalog),
         'travel_plans',(select count(*) from public.travel_plans),
         'travel_plan_areas',(select count(*) from public.travel_plan_areas),
         'travel_plan_members',(select count(*) from public.travel_plan_members),
         'travel_plan_activities',(select count(*) from public.travel_plan_activities),
         'user_saved_cities',(select count(*) from public.user_saved_cities),
         'user_city_visits',(select count(*) from public.user_city_visits),
         'catalogue_collections',(select count(*) from public.catalogue_collections),
         'catalogue_collection_activities',(select count(*) from public.catalogue_collection_activities),
         'user_saved_collections',(select count(*) from public.user_saved_collections),
         'personal_experiences',(select count(*) from public.personal_experiences),
         'catalogue_admins',(select count(*) from public.catalogue_admins),
         'catalogue_contributors',(select count(*) from public.catalogue_contributors),
         'catalogue_submissions',(select count(*) from public.catalogue_submissions)
       ) as findings
union all
select 'Published and official membership counts',to_jsonb(activity_summary)
from activity_summary
union all
select 'City list counts',
  coalesce(jsonb_agg(to_jsonb(city_counts) order by city_counts.city,city_counts.country),'[]'::jsonb)
from (
  select c.name as city,c.country,
    count(a.id) filter (where a.publication_status='published') as published,
    count(a.id) filter (where a.publication_status='published'
      and (to_jsonb(a)->>'is_official_city_list')::boolean is true) as official_published
  from public.cities c left join public.activities a on a.city_id=c.id
  group by c.id,c.name,c.country
) city_counts
union all
select 'City completion foundation and permission metadata',
  jsonb_build_object(
    'membership_column_present',o.membership_column,
    'membership_default',(select column_default from information_schema.columns
      where table_schema='public' and table_name='activities' and column_name='is_official_city_list'),
    'achievement_table_present',o.achievement_oid is not null,
    'achievement_rls_enabled',(select relrowsecurity from pg_catalog.pg_class where oid=o.achievement_oid),
    'rpc_present',o.rpc_oid is not null,
    'rpc_security_definer',(select prosecdef from pg_catalog.pg_proc where oid=o.rpc_oid),
    'anon_can_execute_rpc',has_function_privilege('anon',o.rpc_oid,'EXECUTE'),
    'authenticated_can_execute_rpc',has_function_privilege('authenticated',o.rpc_oid,'EXECUTE'),
    'anon_can_read_achievements',has_table_privilege('anon',o.achievement_oid,'SELECT')
      or has_any_column_privilege('anon',o.achievement_oid,'SELECT'),
    'authenticated_can_read_achievements',has_table_privilege('authenticated',o.achievement_oid,'SELECT'),
    'anon_can_modify_achievements',has_table_privilege('anon',o.achievement_oid,'INSERT,UPDATE,DELETE,TRUNCATE')
      or has_any_column_privilege('anon',o.achievement_oid,'INSERT,UPDATE'),
    'authenticated_can_modify_achievements',has_table_privilege('authenticated',o.achievement_oid,'INSERT,UPDATE,DELETE,TRUNCATE')
      or has_any_column_privilege('authenticated',o.achievement_oid,'INSERT,UPDATE')
  ) from objects o
union all
select 'Activity editorial policies',
  coalesce(jsonb_agg(jsonb_build_object('name',policyname,'command',cmd,'roles',roles,'using',qual,'with_check',with_check) order by policyname),'[]'::jsonb)
from pg_catalog.pg_policies
where schemaname='public' and tablename='activities' and cmd in ('ALL','INSERT','UPDATE')
union all
select 'Public tables with client TRUNCATE',
  coalesce(jsonb_agg(c.relname order by c.relname),'[]'::jsonb)
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind in ('r','p')
  and (has_table_privilege('anon',c.oid,'TRUNCATE') or has_table_privilege('authenticated',c.oid,'TRUNCATE'));
