-- 034: optional canonical region tier (province/state/territory/etc.).
-- No inferred geography, no seeded assignments or changed existing values.
begin;
lock table public.cities,public.catalogue_admin_scopes in share row exclusive mode;
do $guard$
begin
  if (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure) is distinct from '7d8962b8834821dc27897ed66bcfedca'
    or (select replace(prosrc,chr(13)||chr(10),chr(10)) from pg_proc where oid='public.grant_catalogue_admin_scope(uuid,text,uuid,text)'::regprocedure) is distinct from $expected_grant$
declare v_actor uuid:=auth.uid(); v_id uuid; v_reason text:=btrim(regexp_replace(coalesce(p_reason,''),'[[:space:]]+',' ','g'));
begin
  if v_actor is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Global administrator access is required.';
  end if;
  if p_scope_type is null or p_scope_type not in ('country','city') or p_scope_id is null
    or char_length(v_reason) not between 1 and 2000 then
    raise exception 'Choose a country or city and record a reason (1–2000 characters).';
  end if;
  if p_user_id is null or exists(select 1 from public.catalogue_admins where user_id=p_user_id) then
    raise exception 'Choose a member who is not already a global administrator.';
  end if;
  perform 1 from auth.users u where u.id=p_user_id for key share;
  if not found or not exists(select 1 from public.profiles where id=p_user_id) then
    raise exception 'Choose an existing member with a profile.';
  end if;
  if (p_scope_type='country' and not exists(select 1 from public.catalogue_countries where id=p_scope_id))
    or (p_scope_type='city' and not exists(select 1 from public.cities where id=p_scope_id)) then
    raise exception 'The selected country or city is unavailable.';
  end if;
  insert into public.catalogue_admin_scopes(user_id,subject_user_id,scope_type,country_id,city_id,granted_by,grant_reason)
  values(p_user_id,p_user_id,p_scope_type,case when p_scope_type='country' then p_scope_id end,
    case when p_scope_type='city' then p_scope_id end,v_actor,v_reason)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'This member already has this active assignment.';
end;
$expected_grant$
    or (select replace(prosrc,chr(13)||chr(10),chr(10)) from pg_proc where oid='public.has_catalogue_city_scope(uuid)'::regprocedure) is distinct from $expected_read$
  select auth.uid() is not null and exists(
    select 1 from public.cities c join public.catalogue_countries k on k.name=c.country
    where c.id=p_city_id and (public.is_catalogue_admin() or exists(
      select 1 from public.catalogue_admin_scopes s where s.user_id=auth.uid() and s.revoked_at is null
      and ((s.scope_type='city' and s.city_id=c.id) or (s.scope_type='country' and s.country_id=k.id))
    ))
  );
$expected_read$
    or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.lock_catalogue_city_scope(uuid)'::regprocedure) is distinct from 'bbf3f12a70876701b0a736aed2644014'
    or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.catalogue_notification_reviewers(uuid)'::regprocedure) is distinct from '2c0f50f8751ee36ae439a3932005477b'
    or to_regclass('public.catalogue_regions') is not null
    or has_any_column_privilege('authenticated','public.cities','INSERT,UPDATE')
    or has_any_column_privilege('authenticated','public.catalogue_admin_scopes','INSERT,UPDATE')
    or has_any_column_privilege('anon','public.cities','INSERT,UPDATE')
    or has_any_column_privilege('anon','public.catalogue_admin_scopes','INSERT,UPDATE')
  then raise exception 'Unexpected geographic foundation. Stop and inspect.'; end if;
end;
$guard$;

-- A region belongs to exactly one canonical country. Names may repeat in
-- different countries, not within one country. Kind is descriptive only.
create table public.catalogue_regions (
  id uuid primary key default gen_random_uuid(),
  country text not null references public.catalogue_countries(name) on update restrict on delete restrict,
  name text not null check(name<>'' and name=btrim(regexp_replace(name,'[[:space:]]+',' ','g')) and name=normalize(name,NFKC)),
  region_kind text not null check(region_kind<>'' and region_kind=btrim(regexp_replace(region_kind,'[[:space:]]+',' ','g')) and char_length(region_kind)<=80),
  created_at timestamptz not null default now(),
  unique(id,country)
);
create unique index catalogue_regions_country_name_key on public.catalogue_regions(country,lower(name));
alter table public.catalogue_regions enable row level security;
revoke all on public.catalogue_regions from public,anon,authenticated;
grant select on public.catalogue_regions to authenticated;
create policy "Members can read canonical regions" on public.catalogue_regions for select to authenticated using(true);

-- An unmapped city remains valid. Composite FK prevents cross-country links.
alter table public.cities add column region_id uuid;
alter table public.cities add constraint cities_catalogue_region_fkey foreign key(region_id,country)
  references public.catalogue_regions(id,country) on update restrict on delete restrict;
create index cities_catalogue_region_idx on public.cities(region_id) where region_id is not null;
alter table public.catalogue_admin_scopes add column region_id uuid references public.catalogue_regions(id) on delete restrict;
-- Replace exactly the two existing scope_type checks, not the audit checks.
do $constraints$
declare v record; v_count integer;
begin
  select count(*) into v_count from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attname='scope_type'
    where k.conrelid='public.catalogue_admin_scopes'::regclass and k.contype='c' and a.attnum=any(k.conkey);
  if v_count<>2 then raise exception 'Unexpected existing scope target checks.'; end if;
  for v in select k.conname from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attname='scope_type'
    where k.conrelid='public.catalogue_admin_scopes'::regclass and k.contype='c' and a.attnum=any(k.conkey)
  loop execute format('alter table public.catalogue_admin_scopes drop constraint %I',v.conname); end loop;
end;
$constraints$;
alter table public.catalogue_admin_scopes add constraint catalogue_admin_scopes_scope_type_check check(scope_type in ('country','region','city'));
alter table public.catalogue_admin_scopes add constraint catalogue_admin_scopes_target_check check(
  (scope_type='country' and country_id is not null and region_id is null and city_id is null)
  or (scope_type='region' and region_id is not null and country_id is null and city_id is null)
  or (scope_type='city' and city_id is not null and country_id is null and region_id is null)
);
create unique index catalogue_admin_scopes_active_region_key on public.catalogue_admin_scopes(user_id,region_id)
  where revoked_at is null and user_id is not null and scope_type='region';

create or replace function public.grant_catalogue_admin_scope(p_user_id uuid,p_scope_type text,p_scope_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $grant$
declare v_actor uuid:=auth.uid(); v_id uuid; v_reason text:=btrim(regexp_replace(coalesce(p_reason,''),'[[:space:]]+',' ','g'));
begin
  if v_actor is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Global administrator access is required.';
  end if;
  if p_scope_type is null or p_scope_type not in ('country','region','city') or p_scope_id is null
    or char_length(v_reason) not between 1 and 2000 then
    raise exception 'Choose a country, region or city and record a reason (1–2000 characters).';
  end if;
  if p_user_id is null or exists(select 1 from public.catalogue_admins where user_id=p_user_id) then
    raise exception 'Choose a member who is not already a global administrator.';
  end if;
  perform 1 from auth.users u where u.id=p_user_id for key share;
  if not found or not exists(select 1 from public.profiles where id=p_user_id) then
    raise exception 'Choose an existing member with a profile.';
  end if;
  if (p_scope_type='country' and not exists(select 1 from public.catalogue_countries where id=p_scope_id))
    or (p_scope_type='city' and not exists(select 1 from public.cities where id=p_scope_id))
    or (p_scope_type='region' and not exists(select 1 from public.catalogue_regions where id=p_scope_id)) then
    raise exception 'The selected country, region or city is unavailable.';
  end if;
  insert into public.catalogue_admin_scopes(user_id,subject_user_id,scope_type,country_id,city_id,region_id,granted_by,grant_reason)
  values(p_user_id,p_user_id,p_scope_type,case when p_scope_type='country' then p_scope_id end,
    case when p_scope_type='city' then p_scope_id end,
    case when p_scope_type='region' then p_scope_id end,v_actor,v_reason)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'This member already has this active assignment.';
end;
$grant$;

create or replace function public.has_catalogue_city_scope(p_city_id uuid)
returns boolean language sql stable security definer set search_path='' as $scope$
  select auth.uid() is not null and exists(
    select 1 from public.cities c join public.catalogue_countries k on k.name=c.country
    where c.id=p_city_id and (public.is_catalogue_admin() or exists(
      select 1 from public.catalogue_admin_scopes s where s.user_id=auth.uid() and s.revoked_at is null
      and ((s.scope_type='city' and s.city_id=c.id) or (s.scope_type='country' and s.country_id=k.id) or (s.scope_type='region' and s.region_id=c.region_id))
    ))
  );
$scope$;

create or replace function public.lock_catalogue_city_scope(p_city_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $lock$
declare v_id uuid; v_country text; v_region uuid;
begin
  if auth.uid() is null then return false; end if;
  if public.is_catalogue_admin() then return exists(select 1 from public.cities where id=p_city_id); end if;
  -- Lock canonical geography as well as a matching grant until commit.
  select c.country,c.region_id into v_country,v_region from public.cities c where c.id=p_city_id for share;
  if not found then return false; end if;
  select s.id into v_id from public.catalogue_admin_scopes s
    join public.catalogue_countries k on k.name=v_country
    where s.user_id=auth.uid() and s.revoked_at is null
    and ((s.scope_type='city' and s.city_id=p_city_id) or (s.scope_type='country' and s.country_id=k.id) or (s.scope_type='region' and s.region_id=v_region))
    order by s.id limit 1 for share of s;
  return v_id is not null;
end;
$lock$;

create or replace function public.catalogue_notification_reviewers(p_city_id uuid)
returns table(user_id uuid) language sql stable security definer set search_path='' as $recipients$
  select a.user_id from public.catalogue_admins a
  union
  select s.user_id from public.catalogue_admin_scopes s
    join public.cities c on c.id=p_city_id
    join public.catalogue_countries k on k.name=c.country
    where s.user_id is not null and s.revoked_at is null
    and ((s.scope_type='city' and s.city_id=c.id)
      or (s.scope_type='country' and s.country_id=k.id)
      or (s.scope_type='region' and s.region_id=c.region_id));
$recipients$;

-- Existing functions retain their owners and ACLs; no new client write grants.
do $check$
declare f regprocedure; t text;
begin
  foreach t in array array['public.catalogue_regions','public.catalogue_admin_scopes'] loop
    if not exists(select 1 from pg_class where oid=to_regclass(t) and relrowsecurity)
      or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE')
      or has_any_column_privilege('authenticated',t,'INSERT,UPDATE')
      or has_table_privilege('authenticated',t,'DELETE,TRUNCATE')
      or not has_table_privilege('authenticated',t,'SELECT')
    then raise exception 'Unexpected geography table privileges.'; end if;
  end loop;
  foreach f in array array['public.grant_catalogue_admin_scope(uuid,text,uuid,text)'::regprocedure,
    'public.has_catalogue_city_scope(uuid)'::regprocedure,'public.lock_catalogue_city_scope(uuid)'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE')
    then raise exception 'Unexpected region function privileges.'; end if;
  end loop;
  if has_function_privilege('authenticated','public.catalogue_notification_reviewers(uuid)','EXECUTE')
    or has_function_privilege('anon','public.catalogue_notification_reviewers(uuid)','EXECUTE')
    or exists(select 1 from public.cities where region_id is not null)
    or exists(select 1 from public.catalogue_admin_scopes where region_id is not null)
    or exists(select 1 from public.catalogue_regions)
  then raise exception 'Unexpected regional foundation baseline.'; end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
