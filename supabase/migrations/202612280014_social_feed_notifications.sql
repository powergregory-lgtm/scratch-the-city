-- Social notifications and opt-in sharing for the Community activity feed.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  notification_type text not null check (notification_type in ('new_follower')),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc);

alter table public.notifications enable row level security;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

drop policy if exists "Users can view their own notifications" on public.notifications;
create policy "Users can view their own notifications"
  on public.notifications for select
  using (auth.uid() = recipient_id);

drop policy if exists "Users can mark their own notifications read" on public.notifications;
create policy "Users can mark their own notifications read"
  on public.notifications for update
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

create or replace function public.notify_new_follower()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (recipient_id, actor_id, notification_type)
  values (new.followed_id, new.follower_id, 'new_follower');
  return new;
end;
$$;

drop trigger if exists profile_follow_notification on public.profile_follows;
create trigger profile_follow_notification
  after insert on public.profile_follows
  for each row execute function public.notify_new_follower();

-- Memories are private unless the owner explicitly chooses to share them.
alter table public.completions
  add column if not exists shared_with_followers boolean not null default false;

drop policy if exists "Followers can view shared public memories" on public.completions;
create policy "Followers can view shared public memories"
  on public.completions for select
  using (
    shared_with_followers = true
    and exists (
      select 1
      from public.profiles p
      join public.profile_follows f on f.followed_id = p.id
      where p.id = completions.user_id
        and p.is_public = true
        and f.follower_id = auth.uid()
    )
  );
