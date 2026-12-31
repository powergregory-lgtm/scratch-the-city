-- Read-only: run before and after the submission workflow migration.
-- Aggregate counts and permission metadata only; no member text or credentials.
with routines as (
  select 'save_catalogue_suggestion' as name,to_regprocedure('public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)') as oid
  union all select 'review_catalogue_submission',to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)')
), counts as (
  select jsonb_build_object(
    'cities',(select count(*) from public.cities),
    'activities',(select count(*) from public.activities),
    'published_activities',(select count(*) from public.activities where publication_status='published'),
    'official_published',(select count(*) from public.activities where publication_status='published' and is_official_city_list),
    'draft_activities',(select count(*) from public.activities where publication_status='draft'),
    'completions',(select count(*) from public.completions),
    'community_posts',(select count(*) from public.community_posts),
    'list_activities',(select count(*) from public.list_activities),
    'point_transactions',(select count(*) from public.point_transactions),
    'travel_plan_activities',(select count(*) from public.travel_plan_activities),
    'user_city_completions',(select count(*) from public.user_city_completions),
    'catalogue_admins',(select count(*) from public.catalogue_admins),
    'catalogue_contributors',(select count(*) from public.catalogue_contributors),
    'catalogue_submissions',(select count(*) from public.catalogue_submissions),
    'catalogue_collections',(select count(*) from public.catalogue_collections),
    'user_saved_cities',(select count(*) from public.user_saved_cities),
    'user_city_visits',(select count(*) from public.user_city_visits),
    'user_saved_collections',(select count(*) from public.user_saved_collections)
  ) as findings
)
select 'Catalogue and history row counts' as section,findings from counts
union all
select 'Submission status and type counts',coalesce(jsonb_agg(to_jsonb(s) order by s.status,s.submission_type),'[]'::jsonb)
from (select status,submission_type,count(*) as row_count from public.catalogue_submissions group by status,submission_type) s
union all
select 'Submission status constraint',coalesce(jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid))),'[]'::jsonb)
from pg_constraint where conrelid='public.catalogue_submissions'::regclass and conname='catalogue_submissions_status_check'
union all
select 'Submission and editorial foundation',jsonb_build_object(
  'sql_role',current_user,
  'postgres_version',current_setting('server_version'),
  'submission_rls_enabled',c.relrowsecurity,
  'submission_force_rls',c.relforcerowsecurity,
  'submission_owner',pg_get_userbyid(c.relowner),
  'activity_editorial_rpc_present',to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') is not null,
  'published_title_index_present',to_regclass('public.activities_published_city_title_key') is not null,
  'submission_guard_trigger_present',exists(select 1 from pg_trigger where tgrelid=c.oid and tgname='catalogue_submissions_guard_fields' and tgenabled<>'D'),
  'anon_can_read',has_table_privilege('anon',c.oid,'SELECT'),
  'anon_can_mutate',has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'),
  'authenticated_can_read',has_table_privilege('authenticated',c.oid,'SELECT'),
  'authenticated_can_insert',has_table_privilege('authenticated',c.oid,'INSERT'),
  'authenticated_can_update',has_table_privilege('authenticated',c.oid,'UPDATE'),
  'authenticated_can_delete_or_truncate',has_table_privilege('authenticated',c.oid,'DELETE,TRUNCATE')
) from pg_class c where c.oid='public.catalogue_submissions'::regclass
union all
select 'Suggestion and review RPC permissions',jsonb_agg(jsonb_build_object(
  'name',r.name,'present',r.oid is not null,'security_definer',p.prosecdef,
  'anon_execute',case when r.oid is not null then has_function_privilege('anon',r.oid::oid,'EXECUTE') end,
  'authenticated_execute',case when r.oid is not null then has_function_privilege('authenticated',r.oid::oid,'EXECUTE') end
) order by r.name) from routines r left join pg_proc p on p.oid=r.oid
union all
select 'Submission RLS policies',coalesce(jsonb_agg(jsonb_build_object('name',policyname,'command',cmd,
  'permissive',permissive,'roles',roles,'using',qual,'with_check',with_check) order by policyname),'[]'::jsonb)
from pg_policies where schemaname='public' and tablename='catalogue_submissions';
