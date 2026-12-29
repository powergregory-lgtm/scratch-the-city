-- Scratch the City: points, achievement badges, and memory scratch rewards.
alter table public.completions
  add column if not exists reward_points integer not null default 10,
  add column if not exists reward_revealed_at timestamptz;

create table if not exists public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  points integer not null,
  reason text not null,
  source_id uuid,
  created_at timestamptz not null default now(),
  unique (user_id, reason, source_id)
);

create index if not exists point_transactions_user_id_idx
  on public.point_transactions(user_id);

create table if not exists public.badge_catalog (
  badge_key text primary key,
  name text not null,
  description text not null,
  icon text not null,
  threshold integer not null
);

insert into public.badge_catalog (badge_key, name, description, icon, threshold)
values
  ('first_steps', 'First Steps', 'Complete your first experience.', '👣', 1),
  ('city_scout', 'City Scout', 'Complete five experiences.', '🧭', 5),
  ('globe_trotter', 'Globe Trotter', 'Complete ten experiences.', '🌍', 10)
on conflict (badge_key) do update set
  name = excluded.name,
  description = excluded.description,
  icon = excluded.icon,
  threshold = excluded.threshold;

create table if not exists public.user_badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  badge_key text not null references public.badge_catalog(badge_key) on delete cascade,
  earned_at timestamptz not null default now(),
  unique (user_id, badge_key)
);

alter table public.point_transactions enable row level security;
alter table public.badge_catalog enable row level security;
alter table public.user_badges enable row level security;

create policy "Users can view their own point transactions"
  on public.point_transactions for select using (auth.uid() = user_id);
create policy "Badge catalogue is publicly readable"
  on public.badge_catalog for select using (true);
create policy "Users can view their own badges"
  on public.user_badges for select using (auth.uid() = user_id);

grant select on public.point_transactions to authenticated;
grant select on public.badge_catalog to authenticated;
grant select on public.user_badges to authenticated;
grant insert, update on public.completions to authenticated;

-- Existing completed experiences receive their base points and a first scratch reward.
update public.completions
set reward_points = case when reward_points is null or reward_points = 10
  then (array[10, 20, 30, 50])[1 + floor(random() * 4)::int]
  else reward_points end;

insert into public.point_transactions (user_id, points, reason, source_id)
select c.user_id, 50, 'activity_completed', c.id
from public.completions c
on conflict (user_id, reason, source_id) do nothing;

-- If a user already revealed a memory before rewards existed, credit its scratch reward once.
insert into public.point_transactions (user_id, points, reason, source_id)
select c.user_id, c.reward_points, 'memory_scratch_reward', c.id
from public.completions c
where c.revealed_at is not null
on conflict (user_id, reason, source_id) do nothing;

update public.completions
set reward_revealed_at = revealed_at
where revealed_at is not null and reward_revealed_at is null;

insert into public.user_badges (user_id, badge_key)
select c.user_id, b.badge_key
from public.completions c
join public.badge_catalog b on (
  select count(*) from public.completions c2 where c2.user_id = c.user_id
) >= b.threshold
group by c.user_id, b.badge_key
on conflict (user_id, badge_key) do nothing;

create or replace function public.complete_experience(p_activity_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_completion_id uuid;
  v_reward_points integer;
  v_count integer;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to complete an experience.';
  end if;

  if not exists (select 1 from public.activities where id = p_activity_id) then
    raise exception 'That experience could not be found.';
  end if;

  v_reward_points := (array[10, 20, 30, 50])[1 + floor(random() * 4)::int];

  insert into public.completions (user_id, activity_id, reward_points)
  values (v_user_id, p_activity_id, v_reward_points)
  on conflict (user_id, activity_id) do nothing
  returning id into v_completion_id;

  if v_completion_id is null then
    return jsonb_build_object('already_completed', true, 'points_earned', 0);
  end if;

  delete from public.list_activities la
  using public.user_lists ul
  where la.list_id = ul.id
    and ul.user_id = v_user_id
    and ul.is_default = true
    and la.activity_id = p_activity_id;

  insert into public.point_transactions (user_id, points, reason, source_id)
  values (v_user_id, 50, 'activity_completed', v_completion_id);

  select count(*) into v_count
  from public.completions where user_id = v_user_id;

  insert into public.user_badges (user_id, badge_key)
  select v_user_id, badge_key
  from public.badge_catalog
  where threshold <= v_count
  on conflict (user_id, badge_key) do nothing;

  return jsonb_build_object(
    'already_completed', false,
    'points_earned', 50,
    'reward_points', v_reward_points,
    'completion_id', v_completion_id,
    'completed_count', v_count
  );
end;
$$;

create or replace function public.reveal_memory_reward(p_activity_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_completion_id uuid;
  v_reward_points integer;
  v_already_revealed boolean;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to reveal a memory.';
  end if;

  select id, reward_points, (reward_revealed_at is not null)
  into v_completion_id, v_reward_points, v_already_revealed
  from public.completions
  where user_id = v_user_id and activity_id = p_activity_id;

  if v_completion_id is null then
    raise exception 'This completed experience could not be found.';
  end if;

  update public.completions
  set revealed_at = coalesce(revealed_at, now()),
      reward_revealed_at = coalesce(reward_revealed_at, now())
  where id = v_completion_id;

  if not v_already_revealed then
    insert into public.point_transactions (user_id, points, reason, source_id)
    values (v_user_id, v_reward_points, 'memory_scratch_reward', v_completion_id)
    on conflict (user_id, reason, source_id) do nothing;
  end if;

  return jsonb_build_object(
    'reward_points', case when v_already_revealed then 0 else v_reward_points end,
    'already_revealed', v_already_revealed
  );
end;
$$;

grant execute on function public.complete_experience(uuid) to authenticated;
grant execute on function public.reveal_memory_reward(uuid) to authenticated;
