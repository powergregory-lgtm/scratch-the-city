-- Stage 036: global-only canonical geography management.
-- Additive: no inferred mappings, no rewrites or automatic appointments.
begin;
do $guard$
declare t regclass;
begin
  if (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure) is distinct from '7d8962b8834821dc27897ed66bcfedca'
    or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.has_catalogue_city_scope(uuid)'::regprocedure) is distinct from 'c5280d47b0573cf2229bf0828f5801c8'
    or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.lock_catalogue_city_scope(uuid)'::regprocedure) is distinct from '8982178aee4108c0b21a046b762d9f8c'
    or to_regprocedure('public.read_my_catalogue_admin_access()') is null
    or to_regclass('public.catalogue_geography_edits') is not null
    or not exists(select 1 from pg_attribute where attrelid='public.cities'::regclass and attname='slug' and atttypid='text'::regtype and attnotnull and not attisdropped)
    or not exists(select 1 from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attname='slug'
      where k.conrelid='public.cities'::regclass and k.contype='u' and k.conkey=array[a.attnum])
  then raise exception 'Unexpected canonical geography foundation. Stop and inspect.'; end if;
  foreach t in array array['public.cities'::regclass,'public.catalogue_countries'::regclass,'public.catalogue_regions'::regclass,'public.catalogue_admin_scopes'::regclass] loop
    if has_any_column_privilege('authenticated',t,'INSERT,UPDATE')
      or has_any_column_privilege('anon',t,'INSERT,UPDATE')
      or has_table_privilege('authenticated',t,'DELETE,TRUNCATE')
      or has_table_privilege('anon',t,'DELETE,TRUNCATE')
    then raise exception 'Unexpected direct geography write privileges. Stop and inspect.'; end if;
  end loop;
end;
$guard$;

-- Private, append-only management audit. Snapshots have no cascading FKs;
-- removing an actor account does not erase the historical actor UUID.
create table public.catalogue_geography_edits(
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  action text not null check(action in ('create_country','create_region','create_city','map_city_region')),
  target_id uuid not null,
  reason text not null check(char_length(btrim(reason)) between 1 and 2000),
  before_state jsonb,
  after_state jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  check((action='map_city_region')=(before_state is not null))
);
create index catalogue_geography_edits_history_idx on public.catalogue_geography_edits(created_at desc,id desc);
alter table public.catalogue_geography_edits enable row level security;
revoke all on public.catalogue_geography_edits from public,anon,authenticated;
grant select on public.catalogue_geography_edits to authenticated;
create policy "Global administrators can read geography audit" on public.catalogue_geography_edits
  for select to authenticated using((select public.is_catalogue_admin()));

-- Only this narrowly parameterized server-side write path is exposed. Existing
-- city IDs, country names, slugs and experience associations are never modified.
-- A city may be assigned to another region in the SAME country, or unmapped.
-- Region writes are serialized with other city/region management requests.
create function public.manage_catalogue_geography(
  p_action text,p_name text,p_country_id uuid,p_region_id uuid,p_city_id uuid,
  p_expected_region_id uuid,p_region_kind text,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $manage$
declare
  v_actor uuid:=auth.uid(); v_id uuid; v_country text;
  v_name text:=btrim(regexp_replace(normalize(coalesce(p_name,''),NFKC),'[[:space:]]+',' ','g'));
  v_kind text:=btrim(regexp_replace(normalize(coalesce(p_region_kind,''),NFKC),'[[:space:]]+',' ','g'));
  v_reason text:=btrim(regexp_replace(coalesce(p_reason,''),'[[:space:]]+',' ','g'));
  v_before jsonb; v_after jsonb; v_city public.cities%rowtype;
begin
  if v_actor is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Global administrator access is required.';
  end if;
  -- Hold the role row while the mutation completes.
  perform 1 from public.catalogue_admins where user_id=v_actor for share;
  if not found then raise exception using errcode='42501',message='Global administrator access is required.'; end if;
  if p_action is null or p_action not in ('create_country','create_region','create_city','map_city_region')
    or char_length(v_reason) not between 1 and 2000
  then raise exception 'Choose a valid geography action and record a reason (1–2000 characters).'; end if;
  if p_action<>'map_city_region' and char_length(v_name) not between 1 and 160
  then raise exception 'Enter a valid name (1–160 characters).'; end if;
  if p_action='create_region' and char_length(v_kind) not between 1 and 80
  then raise exception 'Enter a region type (1–80 characters).'; end if;
  if (p_action='create_country' and (p_country_id is not null or p_region_id is not null or p_city_id is not null or p_expected_region_id is not null or v_kind<>''))
    or (p_action='create_region' and (p_country_id is null or p_region_id is not null or p_city_id is not null or p_expected_region_id is not null))
    or (p_action='create_city' and (p_country_id is null or p_city_id is not null or p_expected_region_id is not null or v_kind<>''))
    or (p_action='map_city_region' and (p_country_id is null or p_city_id is null or v_name<>'' or v_kind<>''))
  then raise exception 'Invalid geography action parameters.'; end if;

  -- Serializes app-mediated geographic changes, including duplicate checks.
  perform pg_advisory_xact_lock(730036,1);
  if p_action<>'create_country' then
    select name into v_country from public.catalogue_countries where id=p_country_id for key share;
    if not found then raise exception 'The selected country is unavailable.'; end if;
    if p_region_id is not null then
      perform 1 from public.catalogue_regions where id=p_region_id and country=v_country for key share;
      if not found then raise exception 'The selected region must belong to the selected country.'; end if;
    end if;
  end if;
  if p_action='create_country' then
    insert into public.catalogue_countries(name) values(v_name)
      returning id,jsonb_build_object('name',name) into v_id,v_after;
  elsif p_action='create_region' then
    insert into public.catalogue_regions(country,name,region_kind) values(v_country,v_name,v_kind)
      returning id,jsonb_build_object('name',name,'country',country,'region_kind',region_kind) into v_id,v_after;
  else
    if p_action='map_city_region' then
      select * into v_city from public.cities where id=p_city_id for update;
      if not found or v_city.country is distinct from v_country
      then raise exception 'The selected city is unavailable in this country.'; end if;
      if v_city.region_id is distinct from p_expected_region_id
      then raise exception 'City geography changed. Refresh and review again.'; end if;
      if v_city.region_id is not distinct from p_region_id
      then raise exception 'The city already has this region assignment.'; end if;
      v_name:=v_city.name;
    end if;
    -- Same-named cities in distinct, known regions are permitted. If either
    -- city is unmapped, require reconciliation before adding an ambiguous city.
    if exists(select 1 from public.cities c where c.country=v_country
      and lower(btrim(regexp_replace(normalize(c.name,NFKC),'[[:space:]]+',' ','g')))=lower(btrim(regexp_replace(normalize(v_name,NFKC),'[[:space:]]+',' ','g')))
      and (p_city_id is null or c.id<>p_city_id)
      and (c.region_id is null or p_region_id is null or c.region_id=p_region_id))
    then raise exception 'A city with this name already exists in this geography. Review the existing city first.'; end if;
    if p_action='create_city' then
      v_id:=gen_random_uuid();
      -- Stable unique internal slug; display names retain all Unicode characters.
      insert into public.cities(id,name,country,region_id,slug)
        values(v_id,v_name,v_country,p_region_id,'city-'||v_id::text);
    else
      v_id:=v_city.id;
      v_before:=jsonb_build_object('name',v_city.name,'country',v_city.country,'region_id',v_city.region_id);
      update public.cities set region_id=p_region_id where id=v_id;
    end if;
    v_after:=jsonb_build_object('name',v_name,'country',v_country,'region_id',p_region_id);
  end if;
  insert into public.catalogue_geography_edits(actor_id,action,target_id,reason,before_state,after_state)
    values(v_actor,p_action,v_id,v_reason,v_before,v_after);
  return jsonb_build_object('id',v_id,'action',p_action,'state',v_after);
exception when unique_violation then
  raise exception 'This canonical geography already exists. Review the existing entry.';
end;
$manage$;
revoke all on function public.manage_catalogue_geography(text,text,uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.manage_catalogue_geography(text,text,uuid,uuid,uuid,uuid,text,text) to authenticated;
do $check$
begin
  if exists(select 1 from public.catalogue_geography_edits)
    or not exists(select 1 from pg_class where oid='public.catalogue_geography_edits'::regclass and relrowsecurity)
    or has_table_privilege('anon','public.catalogue_geography_edits','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.catalogue_geography_edits','INSERT,UPDATE,DELETE,TRUNCATE')
    or not has_table_privilege('authenticated','public.catalogue_geography_edits','SELECT')
    or has_function_privilege('anon','public.manage_catalogue_geography(text,text,uuid,uuid,uuid,uuid,text,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.manage_catalogue_geography(text,text,uuid,uuid,uuid,uuid,text,text)','EXECUTE')
  then raise exception 'Unexpected geography management baseline or permissions.'; end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
