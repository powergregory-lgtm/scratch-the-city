-- Scratch the City: independent official city-list membership and achievements.
-- Existing published activities are the founder-approved initial official lists.
-- A new published activity is NOT automatically an official list member.
-- City saves/visits, catalogue collections, personal quests, Community, Memories
-- and rewards are independent. No previous migration is changed.

begin;

alter table public.activities
  add column is_official_city_list boolean not null default false;

-- Establish the initial editorial lists without changing publication/verification
-- or creating any activities. Archived/draft entries are not added.
update public.activities
set is_official_city_list = true
where publication_status = 'published';

create index activities_official_city_list_idx
  on public.activities (city_id, id)
  where is_official_city_list and publication_status = 'published';

-- Current activity ownership and catalogue-admin RLS continue to control the
-- flag. Do not grant new client permissions on public.activities.

-- An earned achievement is independent of a save or a visit and cannot be
-- fabricated, edited, or removed by an ordinary client. Keep the exact set of
-- canonical IDs at confirmation, not just a count. This is a private snapshot,
-- not a new catalogue item or a reward/points entry.
create table public.user_city_completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  city_id uuid not null references public.cities(id) on delete restrict,
  completed_at timestamptz not null default now(),
  completed_item_count integer not null check (completed_item_count > 0),
  completed_activity_ids uuid[] not null,
  primary key (user_id, city_id),
  constraint city_completion_snapshot_valid check (
    cardinality(completed_activity_ids) = completed_item_count
    and array_position(completed_activity_ids, null::uuid) is null
  )
);

create index user_city_completions_city_idx
  on public.user_city_completions (city_id);

alter table public.user_city_completions enable row level security;
revoke all on table public.user_city_completions from public, anon, authenticated;
grant select on table public.user_city_completions to authenticated;

create policy "Members can read their private city achievements"
  on public.user_city_completions for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.confirm_city_completion(p_city_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_existing public.user_city_completions%rowtype;
  v_ids uuid[];
  v_total integer;
  v_done integer;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to confirm a city achievement.';
  end if;

  if p_city_id is null then
    raise exception 'Choose a city to confirm.';
  end if;

  -- Returning a previously earned snapshot is idempotent, even after the
  -- official city list changes, an item is archived or a memory is undone.
  select * into v_existing
  from public.user_city_completions
  where user_id = v_user_id and city_id = p_city_id;

  if found then
    return jsonb_build_object('success', true, 'completed_at', v_existing.completed_at,
      'completed_item_count', v_existing.completed_item_count,
      'completed_activity_ids', v_existing.completed_activity_ids);
  end if;

  if not exists (select 1 from public.cities where id = p_city_id) then
    raise exception 'This city is not available.';
  end if;

  -- One MVCC statement evaluates the exact eligible set and the member's
  -- completions together. No saved-city or visited-city record is required.
  -- Exclude unselected, draft and archived activities, even if completed.
  select array_agg(a.id order by a.id),
         count(*)::integer,
         (count(*) filter (where exists (
           select 1 from public.completions co
           where co.user_id = v_user_id and co.activity_id = a.id
         )))::integer
    into v_ids, v_total, v_done
  from public.activities a
  where a.city_id = p_city_id
    and a.is_official_city_list
    and a.publication_status = 'published';

  if v_total = 0 then
    raise exception 'This city does not have an official published list yet.';
  end if;

  if v_done <> v_total then
    raise exception 'Complete every experience on the official city list before confirming it.';
  end if;

  -- A second concurrent confirmation must not replace the first snapshot.
  insert into public.user_city_completions
    (user_id, city_id, completed_item_count, completed_activity_ids)
  values (v_user_id, p_city_id, v_total, v_ids)
  on conflict (user_id, city_id) do nothing;

  select * into strict v_existing
  from public.user_city_completions
  where user_id = v_user_id and city_id = p_city_id;

  return jsonb_build_object('success', true, 'completed_at', v_existing.completed_at,
    'completed_item_count', v_existing.completed_item_count,
    'completed_activity_ids', v_existing.completed_activity_ids);
end;
$function$;

revoke all on function public.confirm_city_completion(uuid) from public, anon, authenticated;
grant execute on function public.confirm_city_completion(uuid) to authenticated;

-- RLS does not protect TRUNCATE; check effective grants including inherited
-- privileges, and ensure no client can directly fabricate or delete snapshots.
do $check$
declare
  v_role text;
begin
  foreach v_role in array array['anon','authenticated'] loop
    if has_table_privilege(v_role, 'public.user_city_completions', 'INSERT,UPDATE,DELETE,TRUNCATE')
        or has_any_column_privilege(v_role, 'public.user_city_completions', 'INSERT,UPDATE') then
      raise exception 'A client role can directly modify city achievement snapshots; review grants.';
    end if;
  end loop;
  if has_table_privilege('anon','public.user_city_completions','SELECT')
      or has_function_privilege('anon','public.confirm_city_completion(uuid)','EXECUTE') then
    raise exception 'Anonymous role has access to private city achievements.';
  end if;
end;
$check$;

notify pgrst, 'reload schema';

commit;
