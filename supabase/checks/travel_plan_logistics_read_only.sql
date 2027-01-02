-- Compact pre/postflight for stage 041. First three sections must match exactly.
-- No record content or user IDs are returned.
begin transaction read only;
select '01 Existing application row fingerprints' as section,
  jsonb_object_agg(table_name,jsonb_build_object('rows',row_count,'fingerprint',fingerprint) order by table_name) as findings
from (
  select 'activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.activities r
  union all
  select 'badge_catalog' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.badge_catalog r
  union all
  select 'catalogue_activity_edits' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_activity_edits r
  union all
  select 'catalogue_admins' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_admins r
  union all
  select 'catalogue_collection_activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collection_activities r
  union all
  select 'catalogue_collection_edits' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collection_edits r
  union all
  select 'catalogue_collection_revisions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collection_revisions r
  union all
  select 'catalogue_collections' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collections r
  union all
  select 'catalogue_contributors' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_contributors r
  union all
  select 'catalogue_official_nomination_events' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_official_nomination_events r
  union all
  select 'catalogue_official_nominations' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_official_nominations r
  union all
  select 'catalogue_submissions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_submissions r
  union all
  select 'cities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.cities r
  union all
  select 'community_posts' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.community_posts r
  union all
  select 'completions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.completions r
  union all
  select 'experience_public_ratings' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_public_ratings r
  union all
  select 'experience_public_reviews' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_public_reviews r
  union all
  select 'experience_rating_display_settings' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_rating_display_settings r
  union all
  select 'experience_review_moderation_audit' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_review_moderation_audit r
  union all
  select 'experience_review_moderation_holds' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_review_moderation_holds r
  union all
  select 'experience_review_reports' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_review_reports r
  union all
  select 'list_activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.list_activities r
  union all
  select 'notifications' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.notifications r
  union all
  select 'personal_experiences' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.personal_experiences r
  union all
  select 'point_transactions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.point_transactions r
  union all
  select 'profile_follows' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.profile_follows r
  union all
  select 'profiles' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.profiles r
  union all
  select 'travel_plan_activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plan_activities r
  union all
  select 'travel_plan_areas' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plan_areas r
  union all
  select 'travel_plan_members' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plan_members r
  union all
  select 'travel_plans' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plans r
  union all
  select 'user_badges' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_badges r
  union all
  select 'user_city_completions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_city_completions r
  union all
  select 'user_city_visits' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_city_visits r
  union all
  select 'user_collection_revision_achievements' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_collection_revision_achievements r
  union all
  select 'user_lists' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_lists r
  union all
  select 'user_saved_cities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_saved_cities r
  union all
  select 'user_saved_collections' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_saved_collections r
  union all
  select 'catalogue_countries' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_countries r
  union all
  select 'catalogue_city_list_order_revisions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_city_list_order_revisions r
  union all
  select 'catalogue_geography_edits' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_geography_edits r
  union all
  select 'catalogue_regions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_regions r
  union all
  select 'completion_city_list_contexts' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.completion_city_list_contexts r
  union all
  select 'community_post_city_list_contexts' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.community_post_city_list_contexts r
  union all
  select 'catalogue_admin_scopes' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_admin_scopes r
  union all
  select 'completion_collection_list_contexts',count(*),md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.completion_collection_list_contexts r
  union all
  select 'community_post_collection_list_contexts',count(*),md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.community_post_collection_list_contexts r
  union all
  select 'conversations',count(*),md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.conversations r
  union all
  select 'messages',count(*),md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.messages r
  union all
  select 'direct_message_catalogue_shares',count(*),md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.direct_message_catalogue_shares r
) s
union all
select '02 Existing table security and constraints',jsonb_build_object(
  'tables_and_column_grants',(select md5(coalesce(jsonb_agg(jsonb_build_object(
    'table',c.relname,'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl,
    'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'nullable',not a.attnotnull,'acl',a.attacl) order by a.attnum)
      from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped)) order by c.relname)::text,'[]'))
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m') and c.relname not in ('travel_plan_logistics')),
  'policies',(select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname)::text,'[]')) from pg_policies p
    where p.schemaname='public' and p.tablename not in ('travel_plan_logistics')),
  'constraints',(select md5(coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,'definition',pg_get_constraintdef(k.oid),'validated',k.convalidated) order by c.relname,k.conname)::text,'[]'))
    from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname not in ('travel_plan_logistics')
      ),
  'triggers',(select md5(coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',g.tgname,'enabled',g.tgenabled,'definition',pg_get_triggerdef(g.oid)) order by c.relname,g.tgname)::text,'[]'))
    from pg_trigger g join pg_class c on c.oid=g.tgrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and not g.tgisinternal and c.relname not in ('travel_plan_logistics')))
union all
select '03 Existing routine definitions and grants',jsonb_build_object(
  'fingerprint',(select md5(coalesce(jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'definition',pg_get_functiondef(p.oid),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl) order by p.oid::regprocedure::text)::text,'[]'))
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in ('f','p') and p.proname not in ('set_travel_plan_day_order','touch_travel_plan_logistics')),
  'global_admin_body',(select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure))
union all
select '04 Travel plan logistics metadata',jsonb_build_object(
 'functions',(select coalesce(jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'settings',p.proconfig,'body_fingerprint',md5(replace(p.prosrc,chr(13)||chr(10),chr(10))),'acl',p.proacl,
 'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),'auth_execute',has_function_privilege('authenticated',p.oid,'EXECUTE')) order by p.proname),'[]'::jsonb) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('set_travel_plan_day_order','touch_travel_plan_logistics')),
 'table',(select jsonb_build_object('rls',c.relrowsecurity,
    'auth_select',has_table_privilege('authenticated',c.oid,'SELECT'),
    'auth_delete',has_table_privilege('authenticated',c.oid,'DELETE'),
    'auth_truncate',has_table_privilege('authenticated',c.oid,'TRUNCATE'),
    'anon_select',has_any_column_privilege('anon',c.oid,'SELECT'),
    'anon_write',has_any_column_privilege('anon',c.oid,'INSERT,UPDATE') or has_table_privilege('anon',c.oid,'DELETE,TRUNCATE'),
    'auth_insert_columns',(select jsonb_agg(a.attname order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and has_column_privilege('authenticated',c.oid,a.attnum,'INSERT')),
    'auth_update_columns',(select jsonb_agg(a.attname order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and has_column_privilege('authenticated',c.oid,a.attnum,'UPDATE')),
    'policies',(select jsonb_agg(to_jsonb(p) order by p.policyname) from pg_policies p where p.schemaname='public' and p.tablename=c.relname),
    'constraints',(select jsonb_agg(pg_get_constraintdef(k.oid) order by k.conname) from pg_constraint k where k.conrelid=c.oid))
    from pg_class c where c.oid=to_regclass('public.travel_plan_logistics')),
 'triggers',(select coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',g.tgname,'enabled',g.tgenabled,'definition',pg_get_triggerdef(g.oid)) order by g.tgname),'[]'::jsonb)
    from pg_trigger g join pg_class c on c.oid=g.tgrelid where g.tgrelid=to_regclass('public.travel_plan_logistics') and not g.tgisinternal),
 'area_identity_index',(select pg_get_indexdef(c.oid) from pg_class c where c.oid=to_regclass('public.travel_plan_areas_logistics_identity_idx')),
 'member_helper',(select pg_get_functiondef(p.oid) from pg_proc p where p.oid='public.is_travel_plan_member(uuid)'::regprocedure),
 'owner_helper',(select pg_get_functiondef(p.oid) from pg_proc p where p.oid='public.is_travel_plan_owner(uuid)'::regprocedure),
 'existing_itinerary_policies',(select jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname) from pg_policies p where p.schemaname='public' and p.tablename in ('travel_plans','travel_plan_areas','travel_plan_activities','travel_plan_members'))
);
commit;
