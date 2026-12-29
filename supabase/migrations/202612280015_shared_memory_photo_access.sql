-- Allow followers to read only photos attached to memories explicitly shared with them.
-- The memory-photos bucket remains private; this adds a narrowly scoped read policy.

create index if not exists completions_shared_user_completed_idx
  on public.completions (user_id, completed_at desc)
  where shared_with_followers = true;

drop policy if exists "Followers can view photos from shared memories" on storage.objects;
create policy "Followers can view photos from shared memories"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'memory-photos'
    and exists (
      select 1
      from public.completions c
      join public.profile_follows f
        on f.followed_id = c.user_id
      join public.profiles p
        on p.id = c.user_id
      where c.photo_path = storage.objects.name
        and c.shared_with_followers = true
        and f.follower_id = auth.uid()
        and p.is_public = true
    )
  );
