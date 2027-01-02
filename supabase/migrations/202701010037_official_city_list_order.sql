-- Editorial ordering for each official city checklist. No existing activities,
-- completions, rewards, collections or posts are changed or backfilled.
begin;

-- Each save is an append-only revision of the visible order. History is
-- available only to administrators with authority over that city.
create table public.catalogue_city_list_order_revisions(
  city_id uuid not null references public.cities(id) on delete restrict,
  revision bigint not null check(revision>0),
  previous_activity_ids uuid[] not null,
  ordered_activity_ids uuid[] not null,
  edited_by uuid not null,
  reason text not null check(char_length(btrim(reason)) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp(),
  primary key(city_id,revision),
  check(cardinality(previous_activity_ids)=cardinality(ordered_activity_ids)),
  check(cardinality(ordered_activity_ids)>1)
);
alter table public.catalogue_city_list_order_revisions enable row level security;
revoke all on public.catalogue_city_list_order_revisions from public,anon,authenticated;
grant select on public.catalogue_city_list_order_revisions to authenticated;
create policy "Assigned administrators can read city list order history"
  on public.catalogue_city_list_order_revisions for select to authenticated
  using(public.has_catalogue_city_scope(city_id));

-- Return ONLY the currently published official membership. The array index
-- (one-based) is the displayed number. Existing city lists keep their
-- created_at/id order until explicitly reordered. Newly admitted items append
-- to the curated order; items absent today never create numbering gaps.
create function public.read_official_city_list_order(p_city_id uuid)
returns uuid[] language plpgsql stable security definer set search_path='' as $read$
declare v_ids uuid[];
begin
  if auth.uid() is null then
    raise exception using errcode='42501',message='Sign in to view the official city list.';
  end if;
  select coalesce(array_agg(a.id order by array_position(r.ordered_activity_ids,a.id) nulls last,a.created_at,a.id),'{}'::uuid[])
    into v_ids
    from public.activities a
    left join lateral (
      select h.ordered_activity_ids from public.catalogue_city_list_order_revisions h
      where h.city_id=p_city_id order by h.revision desc limit 1
    ) r on true
    where a.city_id=p_city_id and a.publication_status='published' and a.is_official_city_list;
  return v_ids;
end;
$read$;
revoke all on function public.read_official_city_list_order(uuid) from public,anon,authenticated;
grant execute on function public.read_official_city_list_order(uuid) to authenticated;

-- Reordering is deliberately separate from admitting/removing experiences.
-- Serialize saves per city, reject outdated screens and accept only an exact
-- permutation. Normal catalogue lifecycle actions remain untouched: if
-- membership changes after validation, the read model hides removed entries
-- and includes newly admitted entries in its deterministic fallback order.
create function public.set_official_city_list_order(
  p_city_id uuid,p_expected_activity_ids uuid[],p_ordered_activity_ids uuid[],p_reason text
) returns uuid[] language plpgsql volatile security definer set search_path='' as $write$
declare
  v_actor uuid:=auth.uid();
  v_current uuid[];
  v_revision bigint;
  v_reason text:=btrim(regexp_replace(coalesce(p_reason,''),'[[:space:]]+',' ','g'));
begin
  if v_actor is null or p_city_id is null then
    raise exception using errcode='42501',message='Administrator access to this city is required.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stc-city-list-order:'||p_city_id::text,0));
  -- Hold a matching global role or canonical city/scope grant through commit.
  perform 1 from public.catalogue_admins where user_id=v_actor for share;
  if found then
    if not exists(select 1 from public.cities where id=p_city_id) then
      raise exception using errcode='42501',message='Administrator access to this city is required.';
    end if;
  elsif not public.lock_catalogue_city_scope(p_city_id) then
    raise exception using errcode='42501',message='Administrator access to this city is required.';
  end if;
  if char_length(v_reason) not between 1 and 2000 then
    raise exception 'Record a reason for this editorial order (1–2000 characters).';
  end if;
  v_current:=public.read_official_city_list_order(p_city_id);
  if p_expected_activity_ids is distinct from v_current then
    raise exception 'The official city list changed. Refresh and review the current order.';
  end if;
  if p_ordered_activity_ids is null
    or array_ndims(p_ordered_activity_ids) is distinct from 1
    or array_lower(p_ordered_activity_ids,1) is distinct from 1
    or cardinality(p_ordered_activity_ids)<>cardinality(v_current)
    or not (p_ordered_activity_ids @> v_current)
  then raise exception 'Reorder each current official experience exactly once.'; end if;
  if p_ordered_activity_ids=v_current then
    raise exception 'The official city list is already in that order.';
  end if;
  select coalesce(max(h.revision),0)+1 into v_revision
    from public.catalogue_city_list_order_revisions h where h.city_id=p_city_id;
  insert into public.catalogue_city_list_order_revisions(city_id,revision,previous_activity_ids,ordered_activity_ids,edited_by,reason)
    values(p_city_id,v_revision,v_current,p_ordered_activity_ids,v_actor,v_reason);
  return public.read_official_city_list_order(p_city_id);
end;
$write$;
revoke all on function public.set_official_city_list_order(uuid,uuid[],uuid[],text) from public,anon,authenticated;
grant execute on function public.set_official_city_list_order(uuid,uuid[],uuid[],text) to authenticated;

do $guard$
declare t regclass:='public.catalogue_city_list_order_revisions'::regclass; f regprocedure;
begin
  if not exists(select 1 from pg_class where oid=t and relrowsecurity)
    or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE')
    or has_any_column_privilege('authenticated',t,'INSERT,UPDATE')
    or has_table_privilege('authenticated',t,'DELETE,TRUNCATE')
    or has_table_privilege('anon',t,'DELETE,TRUNCATE')
    or not has_table_privilege('authenticated',t,'SELECT')
    or exists(select 1 from public.catalogue_city_list_order_revisions)
  then raise exception 'Unexpected city list ordering permissions or baseline.'; end if;
  foreach f in array array['public.read_official_city_list_order(uuid)'::regprocedure,
    'public.set_official_city_list_order(uuid,uuid[],uuid[],text)'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE')
    then raise exception 'Unexpected city list order function permissions.'; end if;
  end loop;
end;
$guard$;
notify pgrst,'reload schema';
commit;
