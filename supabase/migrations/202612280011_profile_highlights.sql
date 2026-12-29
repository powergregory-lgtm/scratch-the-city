alter table public.profiles
  add column if not exists highlight_activity_ids uuid[] not null default '{}'::uuid[];
