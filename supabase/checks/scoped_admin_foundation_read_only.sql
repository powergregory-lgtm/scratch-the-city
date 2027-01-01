-- Compact pre/postflight for stage 030. First three sections must match exactly.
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
) s
union all
select '02 Existing table security and constraints',jsonb_build_object(
  'tables_and_column_grants',(select md5(coalesce(jsonb_agg(jsonb_build_object(
    'table',c.relname,'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl,
    'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'nullable',not a.attnotnull,'acl',a.attacl) order by a.attnum)
      from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped)) order by c.relname)::text,'[]'))
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m') and c.relname not in ('catalogue_countries','catalogue_admin_scopes')),
  'policies',(select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname)::text,'[]')) from pg_policies p
    where p.schemaname='public' and p.tablename not in ('catalogue_countries','catalogue_admin_scopes')),
  'constraints',(select md5(coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,'definition',pg_get_constraintdef(k.oid),'validated',k.convalidated) order by c.relname,k.conname)::text,'[]'))
    from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname not in ('catalogue_countries','catalogue_admin_scopes')
      and not(c.relname='cities' and k.conname='cities_catalogue_country_fkey')),
  'triggers',(select md5(coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',g.tgname,'enabled',g.tgenabled,'definition',pg_get_triggerdef(g.oid)) order by c.relname,g.tgname)::text,'[]'))
    from pg_trigger g join pg_class c on c.oid=g.tgrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and not g.tgisinternal and c.relname not in ('catalogue_countries','catalogue_admin_scopes')))
union all
select '03 Existing routine definitions and grants',jsonb_build_object(
  'fingerprint',(select md5(coalesce(jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'definition',pg_get_functiondef(p.oid),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl) order by p.oid::regprocedure::text)::text,'[]'))
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in ('f','p') and p.proname not in ('grant_catalogue_admin_scope','revoke_catalogue_admin_scope','has_catalogue_city_scope')),
  'global_admin_body',(select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure))
union all
select '04 New scope foundation metadata',jsonb_build_object(
  'existing_country_count',(select count(distinct country) from public.cities),
  'global_admin_count',(select count(*) from public.catalogue_admins),
  'canonical_country_names',(select coalesce(jsonb_agg(country order by country),'[]'::jsonb) from (select distinct country from public.cities)c),
  'tables',(select jsonb_agg(jsonb_build_object('name',x.name,'present',c.oid is not null,'rls',c.relrowsecurity,
    'anon_read',case when c.oid is not null then has_any_column_privilege('anon',c.oid,'SELECT') end,
    'anon_write',case when c.oid is not null then has_any_column_privilege('anon',c.oid,'INSERT,UPDATE') or has_table_privilege('anon',c.oid,'DELETE,TRUNCATE') end,
    'auth_read',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'SELECT') end,
    'auth_write',case when c.oid is not null then has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE') or has_table_privilege('authenticated',c.oid,'DELETE,TRUNCATE') end) order by x.name)
    from (values('catalogue_countries'),('catalogue_admin_scopes')) x(name) left join pg_class c on c.oid=to_regclass('public.'||x.name)),
  'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'settings',p.proconfig,
    'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
    'auth_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
    from (values('grant_catalogue_admin_scope','public.grant_catalogue_admin_scope(uuid,text,uuid,text)'),
    ('revoke_catalogue_admin_scope','public.revoke_catalogue_admin_scope(uuid,text)'),
    ('has_catalogue_city_scope','public.has_catalogue_city_scope(uuid)'))x(name,signature)
    left join pg_proc p on p.oid=to_regprocedure(x.signature)),
  'city_country_fk_valid',exists(select 1 from pg_constraint where conrelid='public.cities'::regclass and conname='cities_catalogue_country_fkey' and contype='f' and convalidated),
  'active_unique_indexes',(select count(*) from pg_index i where i.indexrelid in (to_regclass('public.catalogue_admin_scopes_active_country_key'),to_regclass('public.catalogue_admin_scopes_active_city_key')) and i.indisunique and i.indisvalid and i.indpred is not null),
  'scope_policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname),'[]'::jsonb) from pg_policies p where p.schemaname='public' and p.tablename in ('catalogue_countries','catalogue_admin_scopes')));
commit;
