-- Scratch the City: catalogue foundation preflight, phase 1.
-- READ ONLY: this is one SELECT against database metadata.
-- Run in the Supabase SQL Editor. It does not read member records, change
-- tables, change permissions, apply migrations, or expose credentials.
-- Copy/export the resulting report for review before any live migration.

with expected_foundation(relname) as (
  values
    ('catalogue_admins'),
    ('catalogue_contributors'),
    ('catalogue_submissions'),
    ('catalogue_collections'),
    ('catalogue_collection_activities'),
    ('user_saved_cities'),
    ('user_city_visits'),
    ('user_saved_collections'),
    ('personal_experiences')
),
expected_columns(table_name, column_name) as (
  values
    ('activities', 'publication_status'),
    ('activities', 'verification_status'),
    ('activities', 'verified_at'),
    ('activities', 'verified_by'),
    ('community_posts', 'personal_experience_id')
),
relevant_tables as (
  select c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and c.relname in (
      'cities', 'activities', 'user_lists', 'list_activities',
      'completions', 'community_posts', 'travel_plan_activities',
      'catalogue_admins', 'catalogue_contributors', 'catalogue_submissions',
      'catalogue_collections', 'catalogue_collection_activities',
      'user_saved_cities', 'user_city_visits', 'user_saved_collections',
      'personal_experiences'
    )
),
client_roles as (
  select oid, rolname
  from pg_catalog.pg_roles
  where rolname in ('anon', 'authenticated')
),
checks as (
  select 1 as step, 'Foundation tables present'::text as section,
    jsonb_object_agg(
      e.relname,
      to_regclass(format('public.%I', e.relname)) is not null
      order by e.relname
    ) as details
  from expected_foundation e

  union all

  select 2, 'Foundation columns present',
    jsonb_object_agg(
      format('%s.%s', e.table_name, e.column_name),
      exists (
        select 1
        from information_schema.columns c
        where c.table_schema = 'public'
          and c.table_name = e.table_name
          and c.column_name = e.column_name
      )
      order by e.table_name, e.column_name
    )
  from expected_columns e

  union all

  select 3, 'Foreign keys referencing catalogue and personal items',
    coalesce(jsonb_agg(
      jsonb_build_object(
        'from', k.conrelid::regclass::text,
        'to', k.confrelid::regclass::text,
        'name', k.conname,
        'definition', pg_get_constraintdef(k.oid, true)
      )
      order by k.conrelid::regclass::text, k.conname
    ), '[]'::jsonb)
  from pg_catalog.pg_constraint k
  join relevant_tables t on t.oid = k.confrelid
  where k.contype = 'f'
    and t.relname in ('cities', 'activities', 'catalogue_collections', 'personal_experiences')

  union all

  select 4, 'RLS and effective table grants for client roles',
    coalesce(jsonb_agg(
      jsonb_build_object(
        'table', t.relname,
        'rls_enabled', t.relrowsecurity,
        'role', r.rolname,
        'select', has_table_privilege(r.oid, t.oid, 'SELECT'),
        'insert', has_table_privilege(r.oid, t.oid, 'INSERT'),
        'update', has_table_privilege(r.oid, t.oid, 'UPDATE'),
        'delete', has_table_privilege(r.oid, t.oid, 'DELETE'),
        'truncate', has_table_privilege(r.oid, t.oid, 'TRUNCATE')
      )
      order by t.relname, r.rolname
    ), '[]'::jsonb)
  from relevant_tables t
  cross join client_roles r

  union all

  select 5, 'Relevant database functions present',
    jsonb_build_object(
      'catalogue_admin_check', to_regprocedure('public.is_catalogue_admin()') is not null,
      'catalogue_contributor_check', to_regprocedure('public.is_catalogue_contributor()') is not null,
      'collection_confirmation', to_regprocedure('public.confirm_collection_completion(uuid)') is not null,
      'catalogue_hard_removal_guard', to_regprocedure('public.prevent_catalogue_hard_removal()') is not null,
      'migration_history_table_present', to_regclass('supabase_migrations.schema_migrations') is not null
    )
)
select section, jsonb_pretty(details) as findings
from checks
order by step;
