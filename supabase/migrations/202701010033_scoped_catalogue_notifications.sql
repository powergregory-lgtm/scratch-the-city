-- 033: scope-aware incoming request notifications. No historical backfill.
-- Decisions still notify only the original submitter/nominator.
begin;
lock table public.catalogue_submissions,public.catalogue_official_nominations in share row exclusive mode;
do $guard$
begin
  if (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure) is distinct from '7d8962b8834821dc27897ed66bcfedca'
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='81611de5fbcb35bfdb56945228eeea7c')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.review_official_nomination(uuid,timestamptz,text,text,jsonb)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='f9d2d542e7a4b9b0247a334ae1dcc84f')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.notify_catalogue_submission_transition()') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='cab466cf723c13871c45f9021b3c5d9b')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.notify_official_nomination_transition()') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='25800a9b5e53a96843d17103c6b47289')
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_submissions'::regclass and tgname='catalogue_submission_notify' and tgenabled='O')
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_official_nominations'::regclass and tgname='official_nomination_notify' and tgenabled='O')
  then raise exception 'Unexpected notification foundation. Stop and inspect.'; end if;
end;
$guard$;

-- Internal helper only; never expose a reviewer directory to clients.
-- UNION deduplicates overlapping grants and global membership.
create function public.catalogue_notification_reviewers(p_city_id uuid)
returns table(user_id uuid) language sql stable security definer set search_path='' as $recipients$
  select a.user_id from public.catalogue_admins a
  union
  select s.user_id from public.catalogue_admin_scopes s
    join public.cities c on c.id=p_city_id
    join public.catalogue_countries k on k.name=c.country
    where s.user_id is not null and s.revoked_at is null
    and ((s.scope_type='city' and s.city_id=c.id)
      or (s.scope_type='country' and s.country_id=k.id));
$recipients$;
revoke all on function public.catalogue_notification_reviewers(uuid) from public,anon,authenticated;

create or replace function public.notify_catalogue_submission_transition()
returns trigger
language plpgsql security definer set search_path=''
as $notify$
declare
  v_type text;
begin
  if tg_op='INSERT' then
    if new.status='pending' then v_type:='catalogue_submission_received'; else return new; end if;
  elsif old.status is not distinct from new.status then
    -- A pending suggestion can move to a different canonical city.
    -- Same-city edits remain silent; notify the newly responsible queue.
    if new.status='pending' and old.city_id is distinct from new.city_id then
      v_type:='catalogue_submission_resubmitted';
    else return new; end if;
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

  -- Deliver incoming work only to currently authorized reviewers.
  insert into public.notifications(recipient_id,actor_id,notification_type,catalogue_submission_id)
    select recipient.id,actor.id,v_type,new.id
    from public.catalogue_notification_reviewers(new.city_id) a
    join public.profiles recipient on recipient.id=a.user_id
    join public.profiles actor on actor.id=new.submitter_id
    where recipient.id<>actor.id;
  return new;
end;
$notify$;

create or replace function public.notify_official_nomination_transition()
returns trigger language plpgsql security definer set search_path='' as $notify$
declare v_type text;
begin
 if tg_op='INSERT' then
   if new.status='pending' then v_type:='official_nomination_received'; else return new; end if;
 elsif old.status is not distinct from new.status then return new;
 elsif old.status='changes_requested' and new.status='pending' then v_type:='official_nomination_resubmitted';
 elsif old.status='pending' and new.status in ('changes_requested','accepted','declined') then
   v_type:='official_nomination_'||new.status;
   insert into public.notifications(recipient_id,actor_id,notification_type,official_nomination_id)
   select recipient.id,actor.id,v_type,new.id from public.profiles recipient
   join public.profiles actor on actor.id=new.reviewer_id
   where recipient.id=new.nominator_id and recipient.id<>actor.id;
   return new;
 else return new;
 end if;
 -- Deliver incoming work only to currently authorized reviewers.
 insert into public.notifications(recipient_id,actor_id,notification_type,official_nomination_id)
 select recipient.id,actor.id,v_type,new.id from public.catalogue_notification_reviewers(new.city_id) a
 join public.profiles recipient on recipient.id=a.user_id
 join public.profiles actor on actor.id=new.nominator_id
 where recipient.id<>actor.id;
 return new;
end;
$notify$;

-- Handle owner relocation of a pending suggestion, including city-only writes.
-- Preserve the same trigger name, timing, and function.
drop trigger catalogue_submission_notify on public.catalogue_submissions;
create trigger catalogue_submission_notify after insert or update of status,city_id on public.catalogue_submissions
  for each row execute function public.notify_catalogue_submission_transition();

do $check$
declare f regprocedure;
begin
  foreach f in array array['public.catalogue_notification_reviewers(uuid)'::regprocedure,
    'public.notify_catalogue_submission_transition()'::regprocedure,'public.notify_official_nomination_transition()'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE')
    then raise exception 'Unexpected notification helper privileges.'; end if;
  end loop;
  if has_any_column_privilege('authenticated','public.notifications','INSERT')
    or has_table_privilege('authenticated','public.notifications','UPDATE,DELETE,TRUNCATE')
    or has_column_privilege('authenticated','public.notifications','recipient_id','UPDATE')
    or has_column_privilege('authenticated','public.notifications','actor_id','UPDATE')
    or not has_column_privilege('authenticated','public.notifications','read_at','UPDATE')
    or not exists(select 1 from pg_class where oid='public.notifications'::regclass and relrowsecurity)
  then raise exception 'Unexpected notification client privileges.'; end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
