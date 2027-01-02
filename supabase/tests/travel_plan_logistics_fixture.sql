-- Test-only supplement. The minimal catalogue fixture previously modelled
-- accepted membership only and lacked the itinerary scheduling fields.
-- Restore the real membership and parent/area policy behavior from 020-023
-- in the disposable database before taking the stage 041 baseline.
alter table public.travel_plan_members add column if not exists status text not null default 'accepted'
  check(status in ('accepted','pending'));
alter table public.travel_plan_activities add column if not exists planned_date date;
alter table public.travel_plan_activities add column if not exists planned_time time without time zone;
alter table public.travel_plans add column if not exists name text not null default 'Fixture trip';
alter table public.travel_plan_areas add column if not exists name text not null default 'Fixture neighbourhood';
alter table public.travel_plan_areas add column if not exists position integer not null default 0;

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
revoke all on function public.is_travel_plan_member(uuid) from public,anon,authenticated;
grant execute on function public.is_travel_plan_member(uuid) to authenticated;
revoke all on function public.is_travel_plan_owner(uuid) from public,anon,authenticated;
grant execute on function public.is_travel_plan_owner(uuid) to authenticated;

alter table public.travel_plans enable row level security;
alter table public.travel_plan_areas enable row level security;
alter table public.travel_plan_members enable row level security;
grant select,delete on public.travel_plans to authenticated;
grant update(name) on public.travel_plans to authenticated;
grant select,update,delete on public.travel_plan_areas to authenticated;
grant select on public.travel_plan_members to authenticated;
create policy "Members can view shared travel plans" on public.travel_plans for select to authenticated
  using(public.is_travel_plan_member(id));
create policy "Members can update shared travel plans" on public.travel_plans for update to authenticated
  using(public.is_travel_plan_member(id)) with check(public.is_travel_plan_member(id));
create policy "Only owners can delete empty travel plans" on public.travel_plans for delete to authenticated
  using(public.is_travel_plan_owner(id) and not exists(select 1 from public.travel_plan_activities a where a.plan_id=travel_plans.id));
create policy "Members can view neighbourhoods" on public.travel_plan_areas for select to authenticated
  using(public.is_travel_plan_member(plan_id));
create policy "Members can update neighbourhoods" on public.travel_plan_areas for update to authenticated
  using(public.is_travel_plan_member(plan_id)) with check(public.is_travel_plan_member(plan_id));
create policy "Members can delete empty neighbourhoods" on public.travel_plan_areas for delete to authenticated
  using(public.is_travel_plan_member(plan_id) and not exists(select 1 from public.travel_plan_activities a where a.area_id=travel_plan_areas.id));
create policy "Plan owners and invited users can view memberships" on public.travel_plan_members for select to authenticated
  using(user_id=auth.uid() or public.is_travel_plan_owner(plan_id));
