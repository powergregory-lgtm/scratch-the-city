alter table public.profiles
  add column if not exists wishlist_activity_ids uuid[] not null default '{}'::uuid[];
