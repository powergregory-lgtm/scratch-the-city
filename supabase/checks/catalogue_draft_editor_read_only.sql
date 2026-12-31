-- Read-only live schema review before first catalogue draft authoring.
-- No data writes, no credentials, no private member records.
select 'Activity columns and defaults' as section,
  coalesce(jsonb_agg(jsonb_build_object(
    'column',column_name,'type',data_type,'udt',udt_name,
    'nullable',is_nullable,'default',column_default,
    'max_length',character_maximum_length,'identity',is_identity,'generated',is_generated
  ) order by ordinal_position),'[]'::jsonb) as findings
from information_schema.columns
where table_schema='public' and table_name='activities'

union all

select 'Activity constraints',
  coalesce(jsonb_agg(jsonb_build_object(
    'name',conname,'type',contype,'definition',pg_get_constraintdef(oid)
  ) order by conname),'[]'::jsonb)
from pg_constraint where conrelid='public.activities'::regclass

union all

select 'Activity indexes',
  coalesce(jsonb_agg(jsonb_build_object('name',indexname,'definition',indexdef)
    order by indexname),'[]'::jsonb)
from pg_indexes where schemaname='public' and tablename='activities'

union all

select 'Activity triggers',
  coalesce(jsonb_agg(jsonb_build_object(
    'name',tgname,'definition',pg_get_triggerdef(oid)
  ) order by tgname),'[]'::jsonb)
from pg_trigger where tgrelid='public.activities'::regclass and not tgisinternal

union all

select 'Activity editorial policies',
  coalesce(jsonb_agg(jsonb_build_object(
    'name',policyname,'permissive',permissive,'command',cmd,
    'roles',roles,'using',qual,'with_check',with_check
  ) order by policyname),'[]'::jsonb)
from pg_policies where schemaname='public' and tablename='activities'

union all

select 'Activity table role privileges',
  jsonb_agg(jsonb_build_object(
    'role',role_name,'insert',has_table_privilege(role_name,'public.activities','INSERT'),
    'update',has_table_privilege(role_name,'public.activities','UPDATE'),
    'delete',has_table_privilege(role_name,'public.activities','DELETE'),
    'truncate',has_table_privilege(role_name,'public.activities','TRUNCATE'),
    'select',has_table_privilege(role_name,'public.activities','SELECT'),
    'rls_enabled',(select relrowsecurity from pg_class where oid='public.activities'::regclass)
  ) order by role_name)
from (values ('anon'),('authenticated')) as roles(role_name)

union all

select 'Current catalogue baseline',
  jsonb_build_object(
    'activities',(select count(*) from public.activities),
    'cities',(select count(*) from public.cities),
    'published',(select count(*) from public.activities where publication_status='published'),
    'drafts',(select count(*) from public.activities where publication_status='draft'),
    'official_published',(select count(*) from public.activities where publication_status='published' and is_official_city_list),
    'verified',(select count(*) from public.activities where verification_status='verified'),
    'administrator_count',(select count(*) from public.catalogue_admins),
    'categories',(select coalesce(jsonb_agg(category order by category),'[]'::jsonb)
      from (select distinct category from public.activities where category is not null) as categories)
  );
