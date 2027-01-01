-- Read-only inventory for scoped catalogue administration. Requires migration 029.
-- No member records, private submissions, credentials, or role-holder IDs are returned.
begin transaction read only;
with relevant_tables as (
  select c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relowner
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p')
  and (c.relname in ('cities','activities','notifications','profiles')
       or c.relname like 'catalogue_%' or c.relname like 'experience_review_%'
       or c.relname like 'experience_rating_%'
       or exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname
         and concat_ws(' ',p.qual,p.with_check) ~* 'is_catalogue_admin|catalogue_admins'))
), relevant_functions as (
  select p.oid,p.proname,p.prosecdef,p.provolatile,p.proowner,p.prosrc,p.proconfig
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f'
    and (p.proname ~* 'catalogue|official_nomination|experience_review|rating_display'
      or p.prosrc ~* 'is_catalogue_admin|catalogue_admins')
)
select '01_geographic_model' as section,jsonb_build_object(
  'city_columns',(select jsonb_agg(jsonb_build_object('name',column_name,'type',data_type,'nullable',is_nullable,'default',column_default) order by ordinal_position)
    from information_schema.columns where table_schema='public' and table_name='cities'),
  'country_city_counts',(select coalesce(jsonb_agg(to_jsonb(g) order by country),'[]'::jsonb)
    from (select country,count(*) as cities from public.cities group by country) g),
  'city_constraints',(select jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid),'validated',convalidated) order by conname)
    from pg_constraint where conrelid='public.cities'::regclass),
  'activity_city_fk',(select jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid)) order by conname)
    from pg_constraint where conrelid='public.activities'::regclass and confrelid='public.cities'::regclass)
) as findings
union all
select '02_role_foundation',jsonb_build_object(
  'sql_role',current_user,'global_admin_count',(select count(*) from public.catalogue_admins),
  'contributor_count',(select count(*) from public.catalogue_contributors),
  'role_columns',(select jsonb_agg(jsonb_build_object('table',table_name,'name',column_name,'type',data_type,'nullable',is_nullable,'default',column_default) order by table_name,ordinal_position)
    from information_schema.columns where table_schema='public' and table_name in ('catalogue_admins','catalogue_contributors')),
  'role_constraints',(select jsonb_agg(jsonb_build_object('table',conrelid::regclass::text,'name',conname,'definition',pg_get_constraintdef(oid)) order by conrelid::regclass::text,conname)
    from pg_constraint where conrelid in ('public.catalogue_admins'::regclass,'public.catalogue_contributors'::regclass)),
  'global_check_definition',(select pg_get_functiondef(to_regprocedure('public.is_catalogue_admin()'))),
  'scope_foundation_exists',to_regclass('public.catalogue_admin_scopes') is not null
)
union all
select '03_relevant_table_security',coalesce(jsonb_agg(jsonb_build_object(
  'table',relname,'rls',relrowsecurity,'force_rls',relforcerowsecurity,'owner',pg_get_userbyid(relowner),
  'anon_select',has_table_privilege('anon',oid,'SELECT'),
  'anon_write',has_table_privilege('anon',oid,'INSERT,UPDATE,DELETE,TRUNCATE'),
  'authenticated_select',has_table_privilege('authenticated',oid,'SELECT'),
  'authenticated_insert',has_table_privilege('authenticated',oid,'INSERT'),
  'authenticated_update',has_table_privilege('authenticated',oid,'UPDATE'),
  'authenticated_delete',has_table_privilege('authenticated',oid,'DELETE'),
  'authenticated_truncate',has_table_privilege('authenticated',oid,'TRUNCATE'),
  'client_column_writes',(select coalesce(jsonb_agg(jsonb_build_object('name',a.attname,
    'anon_insert',has_column_privilege('anon',t.oid,a.attnum,'INSERT'),'anon_update',has_column_privilege('anon',t.oid,a.attnum,'UPDATE'),
    'auth_insert',has_column_privilege('authenticated',t.oid,a.attnum,'INSERT'),'auth_update',has_column_privilege('authenticated',t.oid,a.attnum,'UPDATE')) order by a.attnum),'[]'::jsonb)
    from pg_attribute a where a.attrelid=t.oid and a.attnum>0 and not a.attisdropped
    and (has_column_privilege('anon',t.oid,a.attnum,'INSERT,UPDATE') or has_column_privilege('authenticated',t.oid,a.attnum,'INSERT,UPDATE')))
) order by relname),'[]'::jsonb) from relevant_tables t
union all
select '04_relevant_policies',coalesce(jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname),'[]'::jsonb)
  from pg_policies p where p.schemaname='public' and p.tablename in (select relname from relevant_tables)
union all
select '05_editorial_routine_inventory',coalesce(jsonb_agg(jsonb_build_object(
  'signature',oid::regprocedure::text,'security_definer',prosecdef,'volatility',provolatile,'owner',pg_get_userbyid(proowner),
  'settings',proconfig,'anon_execute',has_function_privilege('anon',oid,'EXECUTE'),
  'authenticated_execute',has_function_privilege('authenticated',oid,'EXECUTE'),
  'body_fingerprint',md5(replace(prosrc,chr(13)||chr(10),chr(10))),
  'references_global_admin',prosrc ~* 'is_catalogue_admin|catalogue_admins',
  'references_city',prosrc ~* 'city_id|public\.cities',
  'references_collection',prosrc ~* 'catalogue_collection',
  'references_notification',prosrc ~* 'public\.notifications'
) order by proname,oid::regprocedure::text),'[]'::jsonb) from relevant_functions
union all
select '06_relevant_triggers',coalesce(jsonb_agg(jsonb_build_object(
  'table',t.relname,'name',g.tgname,'enabled',g.tgenabled,'definition',pg_get_triggerdef(g.oid),
  'function',g.tgfoid::regprocedure::text) order by t.relname,g.tgname),'[]'::jsonb)
  from pg_trigger g join relevant_tables t on t.oid=g.tgrelid where not g.tgisinternal
union all
select '07_current_catalogue_baseline',jsonb_build_object(
  'cities',(select count(*) from public.cities),'activities',(select count(*) from public.activities),
  'published',(select count(*) from public.activities where publication_status='published'),
  'official',(select count(*) from public.activities where publication_status='published' and is_official_city_list),
  'submissions',(select count(*) from public.catalogue_submissions),
  'nominations',(select count(*) from public.catalogue_official_nominations),
  'collections',(select count(*) from public.catalogue_collections),
  'notifications',(select count(*) from public.notifications),
  'nomination_notification_trigger',exists(select 1 from pg_trigger where tgrelid='public.catalogue_official_nominations'::regclass and tgname='official_nomination_notify' and tgenabled='O')
);
commit;
