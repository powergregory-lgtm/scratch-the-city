-- Scratch the City: initial relational schema.
-- Run this migration in the Supabase SQL Editor for your new project.

create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  display_name text,
  bio text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.cities (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country text not null,
  country_code text,
  slug text not null unique,
  description text,
  cover_image_url text,
  created_at timestamptz not null default now()
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities(id) on delete cascade,
  title text not null,
  description text,
  category text,
  image_url text,
  address text,
  website_url text,
  estimated_minutes integer,
  created_at timestamptz not null default now()
);

create table public.user_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.list_activities (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.user_lists(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,
  saved_at timestamptz not null default now(),
  unique (list_id, activity_id)
);

create table public.completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,
  completed_at timestamptz not null default now(),
  notes text,
  unique (user_id, activity_id)
);

create index activities_city_id_idx on public.activities(city_id);
create index user_lists_user_id_idx on public.user_lists(user_id);
create index completions_user_id_idx on public.completions(user_id);

-- Automatically create a profile row for each new auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Row Level Security: public catalogue, private user-owned content.
alter table public.profiles enable row level security;
alter table public.cities enable row level security;
alter table public.activities enable row level security;
alter table public.user_lists enable row level security;
alter table public.list_activities enable row level security;
alter table public.completions enable row level security;

create policy "Profiles are viewable by everyone"
  on public.profiles for select using (true);
create policy "Users can insert their own profile"
  on public.profiles for insert with check (auth.uid() = id);
create policy "Users can update their own profile"
  on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "Cities are publicly readable"
  on public.cities for select using (true);
create policy "Activities are publicly readable"
  on public.activities for select using (true);

create policy "Users can view their own lists"
  on public.user_lists for select using (auth.uid() = user_id);
create policy "Users can create their own lists"
  on public.user_lists for insert with check (auth.uid() = user_id);
create policy "Users can update their own lists"
  on public.user_lists for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete their own lists"
  on public.user_lists for delete using (auth.uid() = user_id);

create policy "Users can view saved activities in their lists"
  on public.list_activities for select using (
    exists (select 1 from public.user_lists l where l.id = list_id and l.user_id = auth.uid())
  );
create policy "Users can save activities to their own lists"
  on public.list_activities for insert with check (
    exists (select 1 from public.user_lists l where l.id = list_id and l.user_id = auth.uid())
  );
create policy "Users can remove saved activities from their lists"
  on public.list_activities for delete using (
    exists (select 1 from public.user_lists l where l.id = list_id and l.user_id = auth.uid())
  );

create policy "Users can view their own completions"
  on public.completions for select using (auth.uid() = user_id);
create policy "Users can record their own completions"
  on public.completions for insert with check (auth.uid() = user_id);
create policy "Users can edit their own completions"
  on public.completions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete their own completions"
  on public.completions for delete using (auth.uid() = user_id);
