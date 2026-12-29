alter table public.profiles
  add column if not exists is_public boolean not null default false;

drop policy if exists "Profiles are viewable by everyone" on public.profiles;
create policy "Users can view their own profile and public profiles"
  on public.profiles
  for select
  using (auth.uid() = id or is_public = true);

create table if not exists public.profile_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint profile_follows_no_self_follow check (follower_id <> followed_id)
);

alter table public.profile_follows enable row level security;

grant select, insert, delete on public.profile_follows to authenticated;

drop policy if exists "Users can view follows involving themselves" on public.profile_follows;
create policy "Users can view follows involving themselves"
  on public.profile_follows
  for select
  using (auth.uid() = follower_id or auth.uid() = followed_id);

drop policy if exists "Users can follow public profiles" on public.profile_follows;
create policy "Users can follow public profiles"
  on public.profile_follows
  for insert
  with check (
    auth.uid() = follower_id
    and follower_id <> followed_id
    and exists (
      select 1
      from public.profiles
      where id = followed_id
        and is_public = true
    )
  );

drop policy if exists "Users can unfollow profiles" on public.profile_follows;
create policy "Users can unfollow profiles"
  on public.profile_follows
  for delete
  using (auth.uid() = follower_id);
