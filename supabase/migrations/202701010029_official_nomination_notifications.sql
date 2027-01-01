-- Additive nomination notifications; no backfill. Apply only after isolated tests and backup.
begin;
do $guard$
begin
 if to_regprocedure('public.review_official_nomination(uuid,timestamptz,text,text,jsonb)') is null
 or to_regprocedure('public.notify_catalogue_submission_transition()') is null
 or not exists(select 1 from pg_class where oid='public.notifications'::regclass and relrowsecurity and not relforcerowsecurity and pg_get_userbyid(relowner)=current_user)
 or has_table_privilege('anon','public.notifications','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('authenticated','public.notifications','INSERT,UPDATE,DELETE,TRUNCATE')
 or not has_table_privilege('authenticated','public.notifications','SELECT')
 or not has_column_privilege('authenticated','public.notifications','read_at','UPDATE')
 or exists(select 1 from pg_attribute a where a.attrelid='public.notifications'::regclass and a.attnum>0 and not a.attisdropped and (has_column_privilege('anon','public.notifications',a.attname,'INSERT,UPDATE') or has_column_privilege('authenticated','public.notifications',a.attname,'INSERT') or (a.attname<>'read_at' and has_column_privilege('authenticated','public.notifications',a.attname,'UPDATE'))))
 then raise exception 'Unexpected notification foundation or privileges.'; end if;
end;
$guard$;
alter table public.notifications add column official_nomination_id uuid references public.catalogue_official_nominations(id) on delete cascade;
alter table public.notifications drop constraint notifications_notification_type_check,
 add constraint notifications_notification_type_check check(notification_type in ('new_follower','travel_plan_invitation','community_comment','community_like','catalogue_submission_received','catalogue_submission_resubmitted','catalogue_submission_changes_requested','catalogue_submission_approved','catalogue_submission_declined','official_nomination_received','official_nomination_resubmitted','official_nomination_changes_requested','official_nomination_accepted','official_nomination_declined')),
 drop constraint notifications_catalogue_submission_link_check,
 add constraint notifications_catalogue_submission_link_check check(
 (notification_type in ('catalogue_submission_received','catalogue_submission_resubmitted','catalogue_submission_changes_requested','catalogue_submission_approved','catalogue_submission_declined')
 and catalogue_submission_id is not null and plan_id is null and travel_plan_member_id is null and plan_name is null and post_id is null)
 or (notification_type not in ('catalogue_submission_received','catalogue_submission_resubmitted','catalogue_submission_changes_requested','catalogue_submission_approved','catalogue_submission_declined') and catalogue_submission_id is null)),
 add constraint notifications_official_nomination_link_check check(
 (notification_type in ('official_nomination_received','official_nomination_resubmitted','official_nomination_changes_requested','official_nomination_accepted','official_nomination_declined') and official_nomination_id is not null and catalogue_submission_id is null and plan_id is null and travel_plan_member_id is null and plan_name is null and post_id is null)
 or (notification_type in ('new_follower','travel_plan_invitation','community_comment','community_like','catalogue_submission_received','catalogue_submission_resubmitted','catalogue_submission_changes_requested','catalogue_submission_approved','catalogue_submission_declined') and official_nomination_id is null));
create index notifications_official_nomination_idx on public.notifications(official_nomination_id) where official_nomination_id is not null;
create function public.notify_official_nomination_transition()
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
 -- Global admins today; replace recipient selection with scoped eligibility when scoped roles are introduced.
 insert into public.notifications(recipient_id,actor_id,notification_type,official_nomination_id)
 select recipient.id,actor.id,v_type,new.id from public.catalogue_admins a
 join public.profiles recipient on recipient.id=a.user_id
 join public.profiles actor on actor.id=new.nominator_id
 where recipient.id<>actor.id;
 return new;
end;
$notify$;
revoke all on function public.notify_official_nomination_transition() from public,anon,authenticated;
create trigger official_nomination_notify after insert or update of status on public.catalogue_official_nominations
 for each row execute function public.notify_official_nomination_transition();
do $guard$
begin
 if has_function_privilege('anon','public.notify_official_nomination_transition()','EXECUTE')
 or has_function_privilege('authenticated','public.notify_official_nomination_transition()','EXECUTE')
 or has_column_privilege('authenticated','public.notifications','official_nomination_id','INSERT,UPDATE')
 or has_column_privilege('anon','public.notifications','official_nomination_id','SELECT,INSERT,UPDATE')
 or not has_column_privilege('authenticated','public.notifications','official_nomination_id','SELECT')
 then raise exception 'Unexpected nomination notification privileges.'; end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
