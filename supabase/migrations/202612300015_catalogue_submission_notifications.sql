-- Extend STC's existing in-app notification table for catalogue submissions.
-- No backfill, no change to existing notification rows or ordinary client grants.
-- Apply only after the disposable regression passes and a fresh backup is secured.
begin;

-- Confirm the exact live foundation and existing read-only/mark-read boundary.
do $check$
begin
  if to_regprocedure('public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)') is null
    or to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)') is null then
    raise exception 'Deploy the catalogue submission workflow first.';
  end if;
  if not exists(
    select 1 from pg_catalog.pg_class c
    where c.oid='public.notifications'::regclass and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_catalog.pg_roles r
        where r.rolname=current_user and (r.rolsuper or r.rolbypassrls)))
  ) then raise exception 'Run as the authorized project owner with notification RLS enabled.'; end if;
  if not exists(select 1 from pg_catalog.pg_attribute a where a.attrelid='public.notifications'::regclass
      and a.attname='notification_type' and not a.attisdropped and a.atttypid='text'::regtype)
    or not exists(select 1 from pg_catalog.pg_constraint c where c.conrelid='public.notifications'::regclass
      and c.conname='notifications_notification_type_check' and c.contype='c') then
    raise exception 'Unexpected notification type schema; review the live preflight.';
  end if;
  if has_table_privilege('anon','public.notifications','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.notifications','INSERT,UPDATE,DELETE,TRUNCATE')
    or not has_table_privilege('authenticated','public.notifications','SELECT')
    or not has_column_privilege('authenticated','public.notifications','read_at','UPDATE')
    or has_column_privilege('authenticated','public.notifications','recipient_id','UPDATE')
    or has_column_privilege('authenticated','public.notifications','actor_id','UPDATE')
    or has_column_privilege('authenticated','public.notifications','notification_type','UPDATE') then
    raise exception 'Unexpected notification client privileges; stop and review.';
  end if;
end;
$check$;

-- Retain every existing type verbatim. The nullable link preserves existing
-- notifications and gives the new types an authorized navigation target.
alter table public.notifications add column catalogue_submission_id uuid
  references public.catalogue_submissions(id) on delete cascade;
alter table public.notifications
  drop constraint notifications_notification_type_check,
  add constraint notifications_notification_type_check check(notification_type in (
    'new_follower','travel_plan_invitation','community_comment','community_like',
    'catalogue_submission_received','catalogue_submission_resubmitted',
    'catalogue_submission_changes_requested','catalogue_submission_approved','catalogue_submission_declined'
  )),
  add constraint notifications_catalogue_submission_link_check check(
    (notification_type in ('catalogue_submission_received','catalogue_submission_resubmitted',
      'catalogue_submission_changes_requested','catalogue_submission_approved','catalogue_submission_declined')
      and catalogue_submission_id is not null and plan_id is null and travel_plan_member_id is null
      and plan_name is null and post_id is null)
    or (notification_type in ('new_follower','travel_plan_invitation','community_comment','community_like')
      and catalogue_submission_id is null)
  );
create index notifications_catalogue_submission_idx on public.notifications(catalogue_submission_id)
  where catalogue_submission_id is not null;

-- Only actual committed workflow transitions generate notifications. The
-- AFTER trigger participates in the same transaction as the guarded RPC.
-- No client-supplied recipients or notification content, and no separate
-- client writes. Normal pending edits do not generate repeated notifications.
create function public.notify_catalogue_submission_transition()
returns trigger
language plpgsql security definer set search_path=''
as $notify$
declare
  v_type text;
begin
  if tg_op='INSERT' then
    if new.status='pending' then v_type:='catalogue_submission_received'; else return new; end if;
  elsif old.status is not distinct from new.status then
    return new;
  elsif old.status='changes_requested' and new.status='pending' then
    v_type:='catalogue_submission_resubmitted';
  elsif old.status in ('pending','under_review') and new.status in ('changes_requested','approved','declined') then
    v_type:=case new.status
      when 'changes_requested' then 'catalogue_submission_changes_requested'
      when 'approved' then 'catalogue_submission_approved'
      when 'declined' then 'catalogue_submission_declined' end;
    -- Profile rows are the actual notification FK targets. If either
    -- profile is absent, do not block an otherwise valid submission/review.
    insert into public.notifications(recipient_id,actor_id,notification_type,catalogue_submission_id)
      select recipient.id,actor.id,v_type,new.id
      from public.profiles recipient
      join public.profiles actor on actor.id=new.reviewer_id
      where recipient.id=new.submitter_id and recipient.id<>actor.id;
    return new;
  else
    return new;
  end if;

  -- Deliver new suggestions and requested-change resubmissions to current
  -- administrators with profiles, excluding the submitter themselves.
  insert into public.notifications(recipient_id,actor_id,notification_type,catalogue_submission_id)
    select recipient.id,actor.id,v_type,new.id
    from public.catalogue_admins a
    join public.profiles recipient on recipient.id=a.user_id
    join public.profiles actor on actor.id=new.submitter_id
    where recipient.id<>actor.id;
  return new;
end;
$notify$;

revoke all on function public.notify_catalogue_submission_transition() from public,anon,authenticated;
create trigger catalogue_submission_notify
  after insert or update of status on public.catalogue_submissions
  for each row execute function public.notify_catalogue_submission_transition();

-- Do not grant INSERT/UPDATE or widen the notification SELECT policy. An
-- authenticated client still only has its existing read_at column grant.
do $check$
begin
  if has_function_privilege('anon','public.notify_catalogue_submission_transition()','EXECUTE')
    or has_function_privilege('authenticated','public.notify_catalogue_submission_transition()','EXECUTE')
    or has_table_privilege('anon','public.notifications','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.notifications','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_column_privilege('authenticated','public.notifications','catalogue_submission_id','UPDATE')
    or has_column_privilege('authenticated','public.notifications','catalogue_submission_id','INSERT')
    or not has_column_privilege('authenticated','public.notifications','read_at','UPDATE') then
    raise exception 'Unexpected new notification workflow privileges.';
  end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
