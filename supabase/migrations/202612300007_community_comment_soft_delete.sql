-- Preserve deleted community comments as visible placeholders rather than removing the row.
alter table public.community_post_comments
  add column if not exists deleted_at timestamptz;

-- A commenter can soft-delete their own comment. The owner of the parent post
-- can also moderate comments on their post.
drop policy if exists "Users can edit their own community comments" on public.community_post_comments;
create policy "Users can edit their own community comments"
  on public.community_post_comments for update
  using (
    auth.uid() = author_id
    or exists (
      select 1 from public.community_posts p
      where p.id = community_post_comments.post_id
        and p.author_id = auth.uid()
    )
  )
  with check (
    auth.uid() = author_id
    or exists (
      select 1 from public.community_posts p
      where p.id = community_post_comments.post_id
        and p.author_id = auth.uid()
    )
  );

notify pgrst, 'reload schema';
