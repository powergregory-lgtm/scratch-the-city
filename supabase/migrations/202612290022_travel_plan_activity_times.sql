-- Add optional reservation / itinerary time to travel plan experiences.
alter table public.travel_plan_activities
  add column if not exists planned_time time without time zone;
