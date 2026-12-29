-- Allow visitors to view the follower/following lists of public profiles.
-- The app still displays only public profiles in those lists.
create policy "Public profile connections are viewable"
on public.profile_follows
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = profile_follows.followed_id
      and p.is_public = true
  )
  or exists (
    select 1
    from public.profiles p
    where p.id = profile_follows.follower_id
      and p.is_public = true
  )
);
