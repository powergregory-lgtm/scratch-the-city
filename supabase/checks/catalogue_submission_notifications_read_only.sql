-- Read-only preflight for catalogue submission notifications. No changes.
-- Returns aggregate counts and schema/permission metadata only, no content,
-- member identifiers, credentials or private notification messages.
with baseline as (
  select jsonb_build_object(
    'notifications',(select count(*) from public.notifications),
    'unread_notifications',(select count(*) from public.notifications where read_at is null),
    'catalogue_submissions',(select count(*) from public.catalogue_submissions),
    'catalogue_admins',(select count(*) from public.catalogue_admins),
    'activities',(select count(*) from public.activities),
    'published_activities',(select count(*) from public.activities where publication_status='published'),
    'official_published',(select count(*) from public.activities where publication_status='published' and is_official_city_list),
    'draft_activities',(select count(*) from public.activities where publication_status='draft'),
    'completions',(select count(*) from public.completions),
    'list_activities',(select count(*) from public.list_activities),
    'community_posts',(select count(*) from public.community_posts),
    'community_post_comments',(select count(*) from public.community_post_comments),
    'community_post_likes',(select count(*) from public.community_post_likes),
    'point_transactions',(select count(*) from public.point_transactions),
    'travel_plans',(select count(*) from public.travel_plans),
    'travel_plan_members',(select count(*) from public.travel_plan_members),
    'user_city_completions',(select count(*) from public.user_city_completions)
  ) as findings
), roles as (select unnest(array['anon','authenticated']) as role_name)
select 'Catalogue and notification baseline' as section,findings from baseline
union all
select 'Notification types and unread counts',coalesce(jsonb_agg(to_jsonb(t) order by t.notification_type),'[]'::jsonb)
from (select notification_type::text as notification_type,count(*) as row_count,count(*) filter(where read_at is null) as unread
      from public.notifications group by notification_type) t
union all
select 'Submission status counts',coalesce(jsonb_agg(to_jsonb(t) order by t.status),'[]'::jsonb)
from (select status,count(*) as row_count from public.catalogue_submissions group by status) t
union all
select 'Notification columns and defaults',coalesce(jsonb_agg(jsonb_build_object(
  'column',column_name,'type',data_type,'udt',udt_name,'nullable',is_nullable,
  'default',column_default,'generated',is_generated,'identity',is_identity
) order by ordinal_position),'[]'::jsonb)
from information_schema.columns where table_schema='public' and table_name='notifications'
union all
select 'Notification and submission constraints',coalesce(jsonb_agg(jsonb_build_object(
  'table',conrelid::regclass::text,'name',conname,'definition',pg_get_constraintdef(oid),'type',contype
) order by conrelid::regclass::text,conname),'[]'::jsonb)
from pg_constraint where conrelid in ('public.notifications'::regclass,'public.catalogue_submissions'::regclass)
union all
select 'Notification indexes',coalesce(jsonb_agg(jsonb_build_object('name',indexname,'definition',indexdef) order by indexname),'[]'::jsonb)
from pg_indexes where schemaname='public' and tablename='notifications'
union all
select 'Notification type enum labels (if enum)',coalesce(jsonb_agg(e.enumlabel order by e.enumsortorder),'[]'::jsonb)
from pg_attribute a join pg_enum e on e.enumtypid=a.atttypid
where a.attrelid='public.notifications'::regclass and a.attname='notification_type'
union all
select 'Notification and submission triggers',coalesce(jsonb_agg(jsonb_build_object(
  'table',t.tgrelid::regclass::text,'name',t.tgname,'enabled',t.tgenabled,
  'definition',pg_get_triggerdef(t.oid),'function',p.oid::regprocedure::text,'security_definer',p.prosecdef,'function_owner',pg_get_userbyid(p.proowner)
) order by t.tgrelid::regclass::text,t.tgname),'[]'::jsonb)
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where not t.tgisinternal and t.tgrelid in ('public.notifications'::regclass,'public.catalogue_submissions'::regclass)
union all
select 'Notification RLS policies',coalesce(jsonb_agg(jsonb_build_object(
  'name',policyname,'command',cmd,'roles',roles,'permissive',permissive,'using',qual,'with_check',with_check
) order by policyname),'[]'::jsonb)
from pg_policies where schemaname='public' and tablename='notifications'
union all
select 'Effective notification client privileges',jsonb_agg(jsonb_build_object(
  'role',role_name,'select',has_table_privilege(role_name,'public.notifications','SELECT'),
  'insert',has_table_privilege(role_name,'public.notifications','INSERT'),
  'update',has_table_privilege(role_name,'public.notifications','UPDATE'),
  'delete',has_table_privilege(role_name,'public.notifications','DELETE'),
  'truncate',has_table_privilege(role_name,'public.notifications','TRUNCATE'),
  'update_read_at',has_column_privilege(role_name,'public.notifications','read_at','UPDATE'),
  'update_recipient_id',has_column_privilege(role_name,'public.notifications','recipient_id','UPDATE'),
  'update_notification_type',has_column_privilege(role_name,'public.notifications','notification_type','UPDATE'),
  'update_actor_id',has_column_privilege(role_name,'public.notifications','actor_id','UPDATE')
) order by role_name) from roles
union all
select 'Notification RLS and submission workflow metadata',jsonb_build_object(
  'sql_role',current_user,'postgres_version',current_setting('server_version'),
  'notification_owner',pg_get_userbyid(c.relowner),'notification_rls_enabled',c.relrowsecurity,'notification_force_rls',c.relforcerowsecurity,
  'submission_save_rpc_present',to_regprocedure('public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)') is not null,
  'submission_review_rpc_present',to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)') is not null,
  'submission_notification_link_present',exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='catalogue_submission_id' and not a.attisdropped),
  'submission_notification_trigger_present',exists(select 1 from pg_trigger t where t.tgrelid='public.catalogue_submissions'::regclass and t.tgname='catalogue_submission_notify' and not t.tgisinternal)
) from pg_class c where c.oid='public.notifications'::regclass;
