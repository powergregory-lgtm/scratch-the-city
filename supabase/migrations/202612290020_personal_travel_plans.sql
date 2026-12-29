-- Scratch the City: personal travel plans and neighbourhood organisation.
-- Shared membership/collaboration will be added in a later migration.

create table public.travel_plans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  destination_name text not null,
  destination_country text,
  destination_city_id uuid references public.cities(id) on delete set null,
  description text,
  start_date date,
  end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint travel_plans_name_not_blank check (length(trim(name)) > 0),
  constraint travel_plans_destination_not_blank check (length(trim(destination_name)) > 0),
  constraint travel_plans_dates_valid check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.travel_plan_areas (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.travel_plans(id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint travel_plan_areas_name_not_blank check (length(trim(name)) > 0)
);

create table public.travel_plan_activities (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.travel_plans(id) on delete cascade,
  area_id uuid references public.travel_plan_areas(id) on delete set null,
  activity_id uuid not null references public.activities(id) on delete cascade,
  added_by uuid not null references auth.users(id) on delete restrict,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (plan_id, activity_id)
);

create index travel_plans_owner_id_idx on public.travel_plans(owner_id);
create index travel_plan_areas_plan_id_idx on public.travel_plan_areas(plan_id);
create index travel_plan_activities_plan_id_idx on public.travel_plan_activities(plan_id);
create index travel_plan_activities_area_id_idx on public.travel_plan_activities(area_id);

alter table public.travel_plans enable row level security;
alter table public.travel_plan_areas enable row level security;
alter table public.travel_plan_activities enable row level security;

create policy "Owners can view their travel plans" on public.travel_plans for select using (auth.uid() = owner_id);
create policy "Users can create their own travel plans" on public.travel_plans for insert with check (auth.uid() = owner_id);
create policy "Owners can update their travel plans" on public.travel_plans for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "Owners can delete their travel plans" on public.travel_plans for delete using (auth.uid() = owner_id);

create policy "Owners can view areas in their travel plans" on public.travel_plan_areas for select using (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
);
create policy "Owners can create areas in their travel plans" on public.travel_plan_areas for insert with check (
  auth.uid() = created_by and exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
);
create policy "Owners can update areas in their travel plans" on public.travel_plan_areas for update using (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
) with check (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
);
create policy "Owners can delete areas in their travel plans" on public.travel_plan_areas for delete using (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
);

create policy "Owners can view activities in their travel plans" on public.travel_plan_activities for select using (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
);
create policy "Owners can add activities to their travel plans" on public.travel_plan_activities for insert with check (
  auth.uid() = added_by and
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid()) and
  (area_id is null or exists (select 1 from public.travel_plan_areas a where a.id = area_id and a.plan_id = plan_id))
);
create policy "Owners can reorganise activities in their travel plans" on public.travel_plan_activities for update using (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
) with check (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid()) and
  (area_id is null or exists (select 1 from public.travel_plan_areas a where a.id = area_id and a.plan_id = plan_id))
);
create policy "Owners can remove activities from their travel plans" on public.travel_plan_activities for delete using (
  exists (select 1 from public.travel_plans p where p.id = plan_id and p.owner_id = auth.uid())
);

grant select, insert, update, delete on public.travel_plans to authenticated;
grant select, insert, update, delete on public.travel_plan_areas to authenticated;
grant select, insert, update, delete on public.travel_plan_activities to authenticated;
