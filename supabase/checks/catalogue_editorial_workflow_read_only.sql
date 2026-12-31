-- Read-only pre/postflight for the catalogue editorial workflow.
-- No new or changed activities, no credentials, no private records.

select 'Catalogue and history row counts' as section,
  jsonb_build_object(
    'cities',(select count(*) from public.cities),
    'activities',(select count(*) from public.activities),
    'catalogue_admins',(select count(*) from public.catalogue_admins),
    'catalogue_collections',(select count(*) from public.catalogue_collections),
    'catalogue_submissions',(select count(*) from public.catalogue_submissions),
    'completions',(select count(*) from public.completions),
    'list_activities',(select count(*) from public.list_activities),
    'community_posts',(select count(*) from public.community_posts),
    'travel_plan_activities',(select count(*) from public.travel_plan_activities),
    'point_transactions',(select count(*) from public.point_transactions),
    'user_city_completions',(select count(*) from public.user_city_completions),
    'user_saved_cities',(select count(*) from public.user_saved_cities),
    'user_city_visits',(select count(*) from public.user_city_visits),
    'user_saved_collections',(select count(*) from public.user_saved_collections)
  ) as findings

union all

select 'Publication verification and official membership',
  coalesce(jsonb_agg(jsonb_build_object(
    'publication',publication_status,'verification',verification_status,
    'official',is_official_city_list,'count',n
  ) order by publication_status,verification_status,is_official_city_list),'[]'::jsonb)
from (select publication_status,verification_status,is_official_city_list,count(*) as n
      from public.activities group by 1,2,3) as state_counts

union all

select 'Conflicting normalized published titles (must be empty)',
  coalesce(jsonb_agg(jsonb_build_object('city',city,'country',country,'normalized_title',title_key,'count',n)
    order by country,city,title_key),'[]'::jsonb)
from (
  select c.name as city,c.country,a.city_id,
    lower(btrim(regexp_replace(normalize(a.title,NFKC),'[[:space:]]+',' ','g'))) as title_key,count(*) as n
  from public.activities a join public.cities c on c.id=a.city_id
  where a.publication_status='published'
  group by 1,2,3,4 having count(*)>1
) as conflicts

union all

select 'Activity RLS and editor workflow metadata',
  jsonb_build_object(
    'encoding',current_setting('server_encoding'),
    'sql_role',current_user,
    'activity_owner',pg_get_userbyid(c.relowner),
    'rls_enabled',c.relrowsecurity,
    'force_rls',c.relforcerowsecurity,
    'sql_role_bypass_rls',(select rolsuper or rolbypassrls from pg_roles where rolname=current_user),
    'published_unique_index_present',to_regclass('public.activities_published_city_title_key') is not null,
    'editorial_rpc_present',to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') is not null,
    'rpc_security_definer',(select prosecdef from pg_proc where oid=to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)')),
    'anon_can_execute_rpc',case when to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') is not null
      then has_function_privilege('anon',to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)'),'EXECUTE') end,
    'authenticated_can_execute_rpc',case when to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') is not null
      then has_function_privilege('authenticated',to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)'),'EXECUTE') end,
    'anon_can_delete_or_truncate',has_table_privilege('anon','public.activities','DELETE,TRUNCATE'),
    'authenticated_can_delete_or_truncate',has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE')
  )
from pg_class c where c.oid='public.activities'::regclass

union all

select 'Activity editorial policies',
  coalesce(jsonb_agg(jsonb_build_object('name',policyname,'command',cmd,'permissive',permissive,
    'roles',roles,'using',qual,'with_check',with_check) order by policyname),'[]'::jsonb)
from pg_policies
where schemaname='public' and tablename='activities' and cmd in ('INSERT','UPDATE');
