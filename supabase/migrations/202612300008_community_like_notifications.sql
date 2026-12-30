-- Notify the author when another explorer likes their Community post.
alter table public.notifications
  drop constraint if exists notifications_notification_type_check;

alter table public.notifications
  add constraint notifications_notification_type_check
  check (notification_type in (
    'new_follower',
    'travel_plan_invitation',
    'community_comment',
    'community_like'
  ));

create or replace function public.notify_community_post_like()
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

  if post_author_id is not null and post_author_id <> new.user_id then
    insert into public.notifications (
      recipient_id,
      actor_id,
      notification_type,
      post_id
    )
    values (
      post_author_id,
      new.user_id,
      'community_like',
      new.post_id
    );
  end if;

  return new;
end;
$function$;

drop trigger if exists community_post_like_notification on public.community_post_likes;
create trigger community_post_like_notification
  after insert on public.community_post_likes
  for each row
  execute function public.notify_community_post_like();

notify pgrst, 'reload schema';
