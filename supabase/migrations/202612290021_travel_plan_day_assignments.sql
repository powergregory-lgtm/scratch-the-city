-- Add optional itinerary day assignment while preserving neighbourhood grouping.
alter table public.travel_plan_activities
  add column if not exists planned_date date;

create index if not exists travel_plan_activities_plan_date_idx
  on public.travel_plan_activities(plan_id, planned_date);
