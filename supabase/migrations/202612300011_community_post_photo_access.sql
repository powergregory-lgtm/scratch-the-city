-- Share only author-owned, dedicated Community images. This adds a narrowly
-- scoped authenticated SELECT rule, not public bucket access or write grants.
-- It explicitly enforces post visibility even if post SELECT policies change.
begin;

create index if not exists community_posts_image_path_idx
  on public.community_posts (image_path)
  where image_path is not null;

drop policy if exists "Read photos attached to visible Community posts" on storage.objects;
create policy "Read photos attached to visible Community posts"
  on storage.objects for select to authenticated
  using (
    auth.uid() is not null
    and bucket_id = 'memory-photos'
    and cardinality(storage.foldername(name)) = 2
    and (storage.foldername(name))[2] = 'community'
    and exists (
      select 1
      from public.community_posts cp
      join public.profiles p on p.id = cp.author_id
      where cp.image_path = storage.objects.name
        and cp.author_id::text = (storage.foldername(storage.objects.name))[1]
        and cp.author_id <> auth.uid()
        and p.is_public = true
        and (
          cp.visibility = 'public'
          or (
            cp.visibility = 'followers'
            and exists (
              select 1
              from public.profile_follows f
              where f.follower_id = auth.uid()
                and f.followed_id = cp.author_id
            )
          )
        )
    )
  );

commit;
