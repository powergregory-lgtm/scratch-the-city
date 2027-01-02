-- Practical travel itinerary entries are not catalogue experiences.
-- Existing plans, activities, achievements and memories are not rewritten.
begin;

do $guard$
begin
  if to_regclass('public.travel_plan_logistics') is not null
    or to_regclass('public.travel_plan_areas_logistics_identity_idx') is not null
    or to_regprocedure('public.touch_travel_plan_logistics()') is not null
    or to_regprocedure('public.set_travel_plan_day_order(uuid,date,jsonb,jsonb)') is not null
  then raise exception 'Travel plan logistics already exists. Stop and inspect.'; end if;
  if not exists(select 1 from pg_proc where oid='public.is_travel_plan_member(uuid)'::regprocedure
      and prosecdef and position('m.status = ''accepted''' in prosrc)>0)
    or not exists(select 1 from pg_proc where oid='public.is_travel_plan_owner(uuid)'::regprocedure and prosecdef)
    or (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname in ('travel_plans','travel_plan_areas','travel_plan_activities','travel_plan_members') and c.relrowsecurity)<>4
  then raise exception 'Expected accepted-member travel plan security is missing. Stop and inspect.'; end if;
  if not exists(select 1 from pg_attribute where attrelid='public.travel_plan_activities'::regclass
    and attname='planned_date' and atttypid='date'::regtype and not attisdropped)
    or not exists(select 1 from pg_attribute where attrelid='public.travel_plan_activities'::regclass
    and attname='planned_time' and atttypid='time without time zone'::regtype and not attisdropped)
  then raise exception 'Expected day and time itinerary fields are missing. Stop and inspect.'; end if;
end;
$guard$;

-- The unique area identity enables a composite FK, preventing cross-plan area
-- links and preventing a linked area from being moved to another plan.
create unique index travel_plan_areas_logistics_identity_idx on public.travel_plan_areas(id,plan_id);
create table public.travel_plan_logistics (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.travel_plans(id) on delete restrict,
  area_id uuid,
  added_by uuid not null references auth.users(id) on delete restrict,
  entry_kind text not null check(entry_kind in ('accommodation','transport','reservation','note','other')),
  title text not null check(char_length(title) between 1 and 160 and title ~ '[^[:space:]]'),
  location text check(location is null or char_length(location)<=300),
  booking_reference text check(booking_reference is null or char_length(booking_reference)<=160),
  notes text check(notes is null or char_length(notes)<=2000),
  planned_date date check(planned_date is null or isfinite(planned_date)),
  planned_time time without time zone,
  position integer not null default 0 check(position>=0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint travel_plan_logistics_area_in_plan foreign key(area_id,plan_id)
    references public.travel_plan_areas(id,plan_id) on delete restrict on update restrict
);
create index travel_plan_logistics_plan_day_idx on public.travel_plan_logistics(plan_id,planned_date,position,id);
create index travel_plan_logistics_area_idx on public.travel_plan_logistics(area_id,plan_id);
alter table public.travel_plan_logistics enable row level security;
revoke all on public.travel_plan_logistics from public,anon,authenticated;
grant select,delete on public.travel_plan_logistics to authenticated;
grant insert(plan_id,area_id,added_by,entry_kind,title,location,booking_reference,notes,planned_date,planned_time,position)
  on public.travel_plan_logistics to authenticated;
grant update(area_id,entry_kind,title,location,booking_reference,notes,planned_date,planned_time,position)
  on public.travel_plan_logistics to authenticated;
create policy "Accepted plan members can read logistics"
  on public.travel_plan_logistics for select to authenticated using(public.is_travel_plan_member(plan_id));
create policy "Accepted plan members can add logistics"
  on public.travel_plan_logistics for insert to authenticated
  with check(added_by=auth.uid() and public.is_travel_plan_member(plan_id));
create policy "Accepted plan members can edit logistics"
  on public.travel_plan_logistics for update to authenticated
  using(public.is_travel_plan_member(plan_id)) with check(public.is_travel_plan_member(plan_id));
create policy "Only plan owners can remove logistics"
  on public.travel_plan_logistics for delete to authenticated using(public.is_travel_plan_owner(plan_id));

create function public.touch_travel_plan_logistics()
returns trigger language plpgsql security invoker set search_path='' as $touch$
begin
  new.updated_at:=clock_timestamp();
  return new;
end;
$touch$;
revoke all on function public.touch_travel_plan_logistics() from public,anon,authenticated;
create trigger touch_travel_plan_logistics before update on public.travel_plan_logistics
  for each row execute function public.touch_travel_plan_logistics();

-- Both kinds of itinerary rows can share an atomic day order. The caller
-- supplies the exact current {kind,id,position,planned_time} snapshot sorted
-- by kind/id and an ordered array of {kind,id}, including every day entry.
-- Reject stale membership/positions/times and timed inversions rather than
-- overwriting another collaborator's changes or accepting a forged item ID.
create function public.set_travel_plan_day_order(p_plan_id uuid,p_planned_date date,p_expected jsonb,p_order jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $order$
declare
  v_before jsonb;
  v_keys jsonb;
  v_requested jsonb;
  v_after jsonb;
begin
  if auth.uid() is null or not public.is_travel_plan_member(p_plan_id) then
    raise exception 'Accepted travel plan membership is required.' using errcode='42501';
  end if;
  if p_planned_date is null or not isfinite(p_planned_date)
    or jsonb_typeof(p_expected) is distinct from 'array' or jsonb_typeof(p_order) is distinct from 'array'
  then raise exception 'Choose a valid day and refresh its itinerary.' using errcode='22023'; end if;
  if jsonb_array_length(p_order)>2000 or jsonb_array_length(p_expected)>2000
  then raise exception 'This itinerary day is too large to reorder.' using errcode='22023'; end if;

  -- Lock the parent and existing child rows in a fixed order. The parent
  -- blocks new FK-backed inserts into this plan while the snapshot is checked.
  perform 1 from public.travel_plans where id=p_plan_id for update;
  if not found then raise exception 'This travel plan is not available.' using errcode='42501'; end if;
  perform 1 from public.travel_plan_activities where plan_id=p_plan_id order by id for update;
  perform 1 from public.travel_plan_logistics where plan_id=p_plan_id order by id for update;
  if not public.is_travel_plan_member(p_plan_id) then raise exception 'Accepted travel plan membership is required.' using errcode='42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('kind',x.kind,'id',x.id,'position',x.position,'planned_time',x.planned_time) order by x.kind,x.id),'[]'::jsonb)
  into v_before from (
    select 'experience'::text as kind,id,position,planned_time from public.travel_plan_activities where plan_id=p_plan_id and planned_date=p_planned_date
    union all
    select 'logistics'::text,id,position,planned_time from public.travel_plan_logistics where plan_id=p_plan_id and planned_date=p_planned_date
  ) x;
  if p_expected is distinct from v_before then
    raise exception 'The itinerary changed. Refresh the day before reordering.' using errcode='40001';
  end if;
  if exists(select 1 from jsonb_array_elements(p_order) as e(value)
    where jsonb_typeof(e.value) is distinct from 'object'
      or jsonb_typeof(e.value->'kind') is distinct from 'string'
      or jsonb_typeof(e.value->'id') is distinct from 'string'
      or e.value is distinct from jsonb_build_object('kind',e.value->>'kind','id',e.value->>'id'))
  then raise exception 'Use only valid itinerary references.' using errcode='22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind',e.value->>'kind','id',e.value->>'id') order by e.value->>'kind',e.value->>'id'),'[]'::jsonb)
    into v_keys from jsonb_array_elements(v_before) as e(value);
  select coalesce(jsonb_agg(e.value order by e.value->>'kind',e.value->>'id'),'[]'::jsonb)
    into v_requested from jsonb_array_elements(p_order) as e(value);
  if v_keys is distinct from v_requested then
    raise exception 'The order must contain each entry from this day exactly once.' using errcode='22023';
  end if;

  if exists(
    select 1 from (
      select planned_time,lag(planned_time) over(order by seq) as previous_time from (
        select o.ordinality as seq,(c.value->>'planned_time')::time as planned_time
        from jsonb_array_elements(p_order) with ordinality as o(value,ordinality)
        join jsonb_array_elements(v_before) as c(value)
          on o.value->>'kind'=c.value->>'kind' and o.value->>'id'=c.value->>'id'
        where c.value->>'planned_time' is not null
      ) timed
    ) ordered where previous_time>planned_time
  ) then raise exception 'Timed itinerary entries must remain in chronological order.' using errcode='22023'; end if;

  update public.travel_plan_activities a set position=(o.ordinality-1)::integer
    from jsonb_array_elements(p_order) with ordinality as o(value,ordinality)
    where o.value->>'kind'='experience' and a.id=(o.value->>'id')::uuid
      and a.plan_id=p_plan_id and a.planned_date=p_planned_date and a.position<>(o.ordinality-1)::integer;
  update public.travel_plan_logistics l set position=(o.ordinality-1)::integer
    from jsonb_array_elements(p_order) with ordinality as o(value,ordinality)
    where o.value->>'kind'='logistics' and l.id=(o.value->>'id')::uuid
      and l.plan_id=p_plan_id and l.planned_date=p_planned_date and l.position<>(o.ordinality-1)::integer;

  select coalesce(jsonb_agg(jsonb_build_object('kind',x.kind,'id',x.id,'position',x.position,'planned_time',x.planned_time) order by x.kind,x.id),'[]'::jsonb)
    into v_after from (
      select 'experience'::text as kind,id,position,planned_time from public.travel_plan_activities where plan_id=p_plan_id and planned_date=p_planned_date
      union all
      select 'logistics'::text,id,position,planned_time from public.travel_plan_logistics where plan_id=p_plan_id and planned_date=p_planned_date
    ) x;
  if jsonb_array_length(v_after)<>jsonb_array_length(p_order) or exists(
    select 1 from jsonb_array_elements(p_order) with ordinality as o(value,ordinality)
    where not exists(select 1 from jsonb_array_elements(v_after) as c(value)
      where c.value->>'kind'=o.value->>'kind' and c.value->>'id'=o.value->>'id'
        and (c.value->>'position')::integer=(o.ordinality-1)::integer)
  ) then raise exception 'The itinerary changed. Refresh the day before reordering.' using errcode='40001'; end if;
  return v_after;
end;
$order$;
revoke all on function public.set_travel_plan_day_order(uuid,date,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.set_travel_plan_day_order(uuid,date,jsonb,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
