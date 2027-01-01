-- Stage 030: inert geographic role foundation. Does not widen any existing
-- editorial policy, RPC, notification recipient list or global-admin check.
-- Apply only after the isolated suite and an owner-approved fresh backup.
begin;
lock table public.cities in share row exclusive mode;
do $guard$
begin
  if to_regprocedure('public.is_catalogue_admin()') is null
    or to_regprocedure('public.notify_official_nomination_transition()') is null
    or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure) is distinct from '7d8962b8834821dc27897ed66bcfedca'
    or not exists(select 1 from public.catalogue_admins)
    or has_table_privilege('authenticated','public.cities','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('anon','public.cities','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('authenticated','public.cities','INSERT,UPDATE')
    or has_any_column_privilege('anon','public.cities','INSERT,UPDATE')
    or not exists(select 1 from pg_attribute where attrelid='public.cities'::regclass and attname='country' and attnotnull and not attisdropped and atttypid='text'::regtype)
  then raise exception 'Unexpected global admin or geographic foundation. Stop and inspect.'; end if;
  if exists(select 1 from public.cities where country='' or country<>btrim(regexp_replace(country,'[[:space:]]+',' ','g')) or country<>normalize(country,NFKC))
    or exists(select 1 from public.cities group by lower(country) having count(distinct country)>1)
  then raise exception 'Country names require explicit canonical reconciliation before assigning scopes.'; end if;
end;
$guard$;

-- Seed exact existing canonical names without rewriting cities or using
-- nullable/unvalidated country_code values for authorization. Future countries
-- must be registered by the database owner before a city can reference them.
create table public.catalogue_countries (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check(name<>'' and name=btrim(regexp_replace(name,'[[:space:]]+',' ','g')) and name=normalize(name,NFKC)),
  created_at timestamptz not null default now()
);
create unique index catalogue_countries_normalized_name_key on public.catalogue_countries(lower(name));
insert into public.catalogue_countries(name) select distinct country from public.cities order by country;
alter table public.cities add constraint cities_catalogue_country_fkey foreign key(country)
  references public.catalogue_countries(name) on update restrict on delete restrict;

-- One record per grant. Revocation closes it rather than deleting it;
-- reappointment creates a new record. The nullable live auth FK removes
-- authority on account deletion; subject/actor snapshots retain audit history.
create table public.catalogue_admin_scopes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  subject_user_id uuid not null,
  scope_type text not null check(scope_type in ('country','city')),
  country_id uuid references public.catalogue_countries(id) on delete restrict,
  city_id uuid references public.cities(id) on delete restrict,
  granted_by uuid not null,
  granted_at timestamptz not null default clock_timestamp(),
  grant_reason text not null check(char_length(btrim(grant_reason)) between 1 and 2000),
  revoked_by uuid,
  revoked_at timestamptz,
  revoke_reason text,
  check(user_id is null or user_id=subject_user_id),
  check((scope_type='country' and country_id is not null and city_id is null)
     or (scope_type='city' and city_id is not null and country_id is null)),
  check((revoked_by is null and revoked_at is null and revoke_reason is null)
     or (revoked_by is not null and revoked_at is not null and revoke_reason is not null
         and char_length(btrim(revoke_reason)) between 1 and 2000))
);
create unique index catalogue_admin_scopes_active_country_key on public.catalogue_admin_scopes(user_id,country_id)
  where revoked_at is null and user_id is not null and scope_type='country';
create unique index catalogue_admin_scopes_active_city_key on public.catalogue_admin_scopes(user_id,city_id)
  where revoked_at is null and user_id is not null and scope_type='city';
create index catalogue_admin_scopes_subject_idx on public.catalogue_admin_scopes(subject_user_id,granted_at desc);

alter table public.catalogue_countries enable row level security;
alter table public.catalogue_admin_scopes enable row level security;
revoke all on public.catalogue_countries,public.catalogue_admin_scopes from public,anon,authenticated;
grant select on public.catalogue_countries,public.catalogue_admin_scopes to authenticated;
create policy "Members can read canonical countries" on public.catalogue_countries for select to authenticated using(true);
-- Raw appointment reasons and historical actor IDs remain global-only.
create policy "Global administrators can read scope audit" on public.catalogue_admin_scopes for select to authenticated
  using((select public.is_catalogue_admin()));

create function public.grant_catalogue_admin_scope(p_user_id uuid,p_scope_type text,p_scope_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $grant$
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
$grant$;

create function public.revoke_catalogue_admin_scope(p_assignment_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $revoke$
declare v_actor uuid:=auth.uid(); v_id uuid; v_reason text:=btrim(regexp_replace(coalesce(p_reason,''),'[[:space:]]+',' ','g'));
begin
  if v_actor is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Global administrator access is required.';
  end if;
  if char_length(v_reason) not between 1 and 2000 then
    raise exception 'Record a reason for revocation (1–2000 characters).';
  end if;
  update public.catalogue_admin_scopes set revoked_at=clock_timestamp(),revoked_by=v_actor,revoke_reason=v_reason
  where id=p_assignment_id and user_id is not null and revoked_at is null returning id into v_id;
  if not found then raise exception 'This assignment is no longer active.'; end if;
  return v_id;
end;
$revoke$;

-- Scope predicate for future editorial policies/RPCs. This release does NOT
-- wire it into any existing authorization boundary. It reveals only the
-- caller's own geographic eligibility, not other members' assignments.
create function public.has_catalogue_city_scope(p_city_id uuid)
returns boolean language sql stable security definer set search_path='' as $scope$
  select auth.uid() is not null and exists(
    select 1 from public.cities c join public.catalogue_countries k on k.name=c.country
    where c.id=p_city_id and (public.is_catalogue_admin() or exists(
      select 1 from public.catalogue_admin_scopes s where s.user_id=auth.uid() and s.revoked_at is null
      and ((s.scope_type='city' and s.city_id=c.id) or (s.scope_type='country' and s.country_id=k.id))
    ))
  );
$scope$;

revoke all on function public.grant_catalogue_admin_scope(uuid,text,uuid,text),
  public.revoke_catalogue_admin_scope(uuid,text),public.has_catalogue_city_scope(uuid) from public,anon,authenticated;
grant execute on function public.grant_catalogue_admin_scope(uuid,text,uuid,text),
  public.revoke_catalogue_admin_scope(uuid,text),public.has_catalogue_city_scope(uuid) to authenticated;

do $guard$
begin
  if (select count(*) from public.catalogue_countries)<>(select count(distinct country) from public.cities)
    or exists(select 1 from public.catalogue_admin_scopes)
    or exists(select 1 from public.cities c where not exists(select 1 from public.catalogue_countries k where k.name=c.country))
    or exists(select 1 from (values('public.catalogue_countries'::regclass),('public.catalogue_admin_scopes'::regclass)) as t(oid)
       where has_any_column_privilege('anon',t.oid,'SELECT,INSERT,UPDATE')
       or has_table_privilege('anon',t.oid,'DELETE,TRUNCATE')
       or has_any_column_privilege('authenticated',t.oid,'INSERT,UPDATE')
       or has_table_privilege('authenticated',t.oid,'DELETE,TRUNCATE')
       or not has_table_privilege('authenticated',t.oid,'SELECT'))
    or exists(select 1 from (values('public.grant_catalogue_admin_scope(uuid,text,uuid,text)'::regprocedure),
       ('public.revoke_catalogue_admin_scope(uuid,text)'::regprocedure),('public.has_catalogue_city_scope(uuid)'::regprocedure)) as f(oid)
       where has_function_privilege('anon',f.oid,'EXECUTE') or not has_function_privilege('authenticated',f.oid,'EXECUTE'))
  then raise exception 'Unexpected scoped administrator metadata or grants.'; end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
