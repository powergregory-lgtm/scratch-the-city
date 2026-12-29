-- Add optional itinerary day assignment while preserving neighbourhood grouping.
alter table public.travel_plan_activities
  add column if not exists planned_date date;

create index if not exists travel_plan_activities_plan_date_idx
  on public.travel_plan_activities(plan_id, planned_date);

-- Backfill countries for common destination names already saved in personal plans.
update public.travel_plans
set destination_country = case lower(trim(destination_name))
  when 'los angeles' then 'United States'
  when 'san francisco' then 'United States'
  when 'chicago' then 'United States'
  when 'miami' then 'United States'
  when 'las vegas' then 'United States'
  when 'seattle' then 'United States'
  when 'boston' then 'United States'
  when 'washington dc' then 'United States'
  when 'washington, dc' then 'United States'
  when 'toronto' then 'Canada'
  when 'vancouver' then 'Canada'
  when 'montreal' then 'Canada'
  when 'ottawa' then 'Canada'
  when 'london' then 'United Kingdom'
  when 'edinburgh' then 'United Kingdom'
  when 'manchester' then 'United Kingdom'
  when 'rome' then 'Italy'
  when 'milan' then 'Italy'
  when 'florence' then 'Italy'
  when 'barcelona' then 'Spain'
  when 'madrid' then 'Spain'
  when 'amsterdam' then 'Netherlands'
  when 'berlin' then 'Germany'
  when 'lisbon' then 'Portugal'
  when 'tokyo' then 'Japan'
  when 'kyoto' then 'Japan'
  when 'osaka' then 'Japan'
  when 'sydney' then 'Australia'
  when 'melbourne' then 'Australia'
  else destination_country
end
where destination_country is null
  and lower(trim(destination_name)) in (
    'los angeles','san francisco','chicago','miami','las vegas','seattle','boston',
    'washington dc','washington, dc','toronto','vancouver','montreal','ottawa',
    'london','edinburgh','manchester','rome','milan','florence','barcelona','madrid',
    'amsterdam','berlin','lisbon','tokyo','kyoto','osaka','sydney','melbourne'
  );
