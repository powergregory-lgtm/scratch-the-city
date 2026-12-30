-- Use a narrowly scoped database function for comment soft deletion.
-- This avoids clients silently treating an RLS-filtered update as success.
create or replace function public.soft_delete_community_comment(p_comment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  deleted_comment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in to delete a comment.';
  end if;

  update public.community_post_comments c
  set deleted_at = coalesce(c.deleted_at, now()),
      updated_at = now()
  where c.id = p_comment_id
    and (
      c.author_id = auth.uid()
      or exists (
        select 1
        from public.community_posts p
        where p.id = c.post_id
          and p.author_id = auth.uid()
      )
    )
  returning c.id into deleted_comment_id;

  if deleted_comment_id is null then
    raise exception 'Comment not found or you do not have permission to delete it.';
  end if;

  return deleted_comment_id;
end;
$function$;

grant execute on function public.soft_delete_community_comment(uuid) to authenticated;

notify pgrst, 'reload schema';
