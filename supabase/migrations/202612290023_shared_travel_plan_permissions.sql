-- Shared Travel Plan membership and role-based permissions.
-- Owners retain destructive control; accepted members can collaborate on plan content.

create table public.travel_plan_members (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.travel_plans(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (plan_id, user_id)
);

create index travel_plan_members_user_status_idx
  on public.travel_plan_members(user_id, status);
create index travel_plan_members_plan_status_idx
  on public.travel_plan_members(plan_id, status);

alter table public.travel_plan_members enable row level security;

-- Security-definer helpers avoid recursive RLS checks when policies inspect membership.
create or replace function public.is_travel_plan_owner(p_plan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.travel_plans p
    where p.id = p_plan_id and p.owner_id = auth.uid()
  );
$$;

create or replace function public.is_travel_plan_member(p_plan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_travel_plan_owner(p_plan_id)
    or exists (
      select 1 from public.travel_plan_members m
      where m.plan_id = p_plan_id
        and m.user_id = auth.uid()
        and m.status = 'accepted'
    );
$$;

revoke all on function public.is_travel_plan_owner(uuid) from public;
revoke all on function public.is_travel_plan_member(uuid) from public;
grant execute on function public.is_travel_plan_owner(uuid) to authenticated;
grant execute on function public.is_travel_plan_member(uuid) to authenticated;

grant select, insert, delete on public.travel_plan_members to authenticated;
revoke update on public.travel_plan_members from authenticated;
grant update (status, accepted_at) on public.travel_plan_members to authenticated;

create policy "Plan owners and invited users can view memberships"
  on public.travel_plan_members for select to authenticated
  using (user_id = auth.uid() or public.is_travel_plan_owner(plan_id));

create policy "Plan owners can invite members"
  on public.travel_plan_members for insert to authenticated
  with check (
    public.is_travel_plan_owner(plan_id)
    and invited_by = auth.uid()
    and status = 'pending'
  );

create policy "Invited users can accept their invitations"
  on public.travel_plan_members for update to authenticated
  using (user_id = auth.uid() and status = 'pending')
  with check (user_id = auth.uid() and status = 'accepted');

create policy "Plan owners can remove members"
  on public.travel_plan_members for delete to authenticated
  using (public.is_travel_plan_owner(plan_id));

-- Travel Plans: owners and accepted members can view/edit plan details.
drop policy if exists "Owners can view their travel plans" on public.travel_plans;
drop policy if exists "Owners can update their travel plans" on public.travel_plans;
drop policy if exists "Owners can delete their travel plans" on public.travel_plans;

create policy "Members can view shared travel plans"
  on public.travel_plans for select to authenticated
  using (public.is_travel_plan_member(id));

create policy "Members can update shared travel plans"
  on public.travel_plans for update to authenticated
  using (public.is_travel_plan_member(id))
  with check (public.is_travel_plan_member(id));

create policy "Only owners can delete empty travel plans"
  on public.travel_plans for delete to authenticated
  using (
    public.is_travel_plan_owner(id)
    and not exists (
      select 1 from public.travel_plan_activities a
      where a.plan_id = travel_plans.id
    )
  );

-- Prevent collaborators from transferring ownership.
revoke update on public.travel_plans from authenticated;
grant update (name, destination_name, destination_country, destination_city_id, description, start_date, end_date, updated_at)
  on public.travel_plans to authenticated;

-- Neighbourhoods: all accepted members can create, rename, reorder and remove
-- neighbourhoods, but a neighbourhood must be empty before anyone can delete it.
drop policy if exists "Owners can view areas in their travel plans" on public.travel_plan_areas;
drop policy if exists "Owners can create areas in their travel plans" on public.travel_plan_areas;
drop policy if exists "Owners can update areas in their travel plans" on public.travel_plan_areas;
drop policy if exists "Owners can delete areas in their travel plans" on public.travel_plan_areas;

create policy "Members can view neighbourhoods"
  on public.travel_plan_areas for select to authenticated
  using (public.is_travel_plan_member(plan_id));

create policy "Members can create neighbourhoods"
  on public.travel_plan_areas for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_travel_plan_member(plan_id)
  );

create policy "Members can update neighbourhoods"
  on public.travel_plan_areas for update to authenticated
  using (public.is_travel_plan_member(plan_id))
  with check (public.is_travel_plan_member(plan_id));

create policy "Members can delete empty neighbourhoods"
  on public.travel_plan_areas for delete to authenticated
  using (
    public.is_travel_plan_member(plan_id)
    and not exists (
      select 1 from public.travel_plan_activities a
      where a.area_id = travel_plan_areas.id
    )
  );

-- Experiences: all accepted members can add and reorganise, but only the
-- plan owner can remove an experience from the shared plan.
drop policy if exists "Owners can view activities in their travel plans" on public.travel_plan_activities;
drop policy if exists "Owners can add activities to their travel plans" on public.travel_plan_activities;
drop policy if exists "Owners can reorganise activities in their travel plans" on public.travel_plan_activities;
drop policy if exists "Owners can remove activities from their travel plans" on public.travel_plan_activities;

create policy "Members can view planned experiences"
  on public.travel_plan_activities for select to authenticated
  using (public.is_travel_plan_member(plan_id));

create policy "Members can add planned experiences"
  on public.travel_plan_activities for insert to authenticated
  with check (
    added_by = auth.uid()
    and public.is_travel_plan_member(plan_id)
    and (
      area_id is null
      or exists (
        select 1 from public.travel_plan_areas a
        where a.id = area_id and a.plan_id = travel_plan_activities.plan_id
      )
    )
  );

create policy "Members can reorganise planned experiences"
  on public.travel_plan_activities for update to authenticated
  using (public.is_travel_plan_member(plan_id))
  with check (
    public.is_travel_plan_member(plan_id)
    and (
      area_id is null
      or exists (
        select 1 from public.travel_plan_areas a
        where a.id = area_id and a.plan_id = travel_plan_activities.plan_id
      )
    )
  );

create policy "Only owners can remove planned experiences"
  on public.travel_plan_activities for delete to authenticated
  using (public.is_travel_plan_owner(plan_id));

notify pgrst, 'reload schema';
