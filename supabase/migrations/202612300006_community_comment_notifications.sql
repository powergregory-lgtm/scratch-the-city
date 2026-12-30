-- Notify the author when another explorer comments on their Community post.
alter table public.notifications
  drop constraint if exists notifications_notification_type_check;

alter table public.notifications
  add constraint notifications_notification_type_check
  check (notification_type in ('new_follower', 'travel_plan_invitation', 'community_comment'));

alter table public.notifications
  add column if not exists post_id uuid references public.community_posts(id) on delete cascade;

create index if not exists notifications_community_post_idx
  on public.notifications (post_id)
  where post_id is not null;

create or replace function public.notify_community_post_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  post_author_id uuid;
begin
  select author_id into post_author_id
  from public.community_posts
  where id = new.post_id;

  if post_author_id is not null and post_author_id <> new.author_id then
    insert into public.notifications (
      recipient_id,
      actor_id,
      notification_type,
      post_id
    )
    values (
      post_author_id,
      new.author_id,
      'community_comment',
      new.post_id
    );
  end if;

  return new;
end;
$function$;

drop trigger if exists community_post_comment_notification on public.community_post_comments;
create trigger community_post_comment_notification
  after insert on public.community_post_comments
  for each row
  execute function public.notify_community_post_comment();

notify pgrst, 'reload schema';
