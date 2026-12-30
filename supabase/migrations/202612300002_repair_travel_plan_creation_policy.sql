-- Restore the owner-only INSERT policy for creating Travel Plans.
-- This is intentionally separate from collaboration permissions:
-- only the signed-in creator may insert a plan they own.

drop policy if exists "Users can create their own travel plans" on public.travel_plans;

create policy "Users can create their own travel plans"
  on public.travel_plans
  for insert
  to authenticated
  with check (auth.uid() = owner_id);

grant insert on public.travel_plans to authenticated;

notify pgrst, 'reload schema';
