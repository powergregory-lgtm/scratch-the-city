-- Disposable fixture only; run after the actual notification migration.
create temp table notification_baseline as
select (select jsonb_agg(to_jsonb(n) order by n.id) from public.notifications n) as notices,
       (select count(*) from public.activities) as activities,
       (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a where publication_status='published') as published,
       (select jsonb_agg(to_jsonb(c) order by c.id) from public.completions c) as completions,
       (select jsonb_agg(to_jsonb(c) order by c.user_id,c.city_id) from public.user_city_completions c) as city_achievements,
       (select count(*) from public.list_activities) as saved,
       (select count(*) from public.community_posts) as posts,
       (select count(*) from public.point_transactions) as points,
       (select count(*) from public.travel_plan_activities) as plan_items;

do $test$
begin
  if (select count(*) from public.notifications)<>4
    or exists(select 1 from public.notifications where catalogue_submission_id is not null) then
    raise exception 'FAIL: notification migration backfilled or changed legacy notices';
  end if;
  if has_function_privilege('anon','public.notify_catalogue_submission_transition()','EXECUTE')
    or has_function_privilege('authenticated','public.notify_catalogue_submission_transition()','EXECUTE')
    or has_column_privilege('authenticated','public.notifications','catalogue_submission_id','UPDATE')
    or not has_column_privilege('authenticated','public.notifications','read_at','UPDATE') then
    raise exception 'FAIL: incorrect client privileges';
  end if;
end;
$test$;

-- Add a second admin and an unrelated member for multi-recipient and RLS
-- checks. A separate valid auth account without a profile tests FK safety.
insert into public.catalogue_admins(user_id,created_by)
  values('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001');
insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8000-000000000005');
insert into public.profiles(id,is_public,username) values('00000000-0000-4000-8000-000000000004',false,'fixture-notification-outsider');

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare
  v_member uuid:=auth.uid();
  v_admin uuid:='00000000-0000-4000-8000-000000000001';
  v_admin2 uuid:='00000000-0000-4000-8000-000000000003';
  v_outsider uuid:='00000000-0000-4000-8000-000000000004';
  v_no_profile uuid:='00000000-0000-4000-8000-000000000005';
  v_city uuid:='10000000-0000-4000-8000-000000000001';
  v_id uuid;
  v_decline uuid;
  v_link uuid;
  v_link_token timestamptz;
  v_existing uuid;
  v_own_admin uuid;
  v_missing uuid;
  v_admin_notice uuid;
  v_draft uuid;
  v_token timestamptz;
  v_original_token timestamptz;
  v_decline_token timestamptz;
  v_result jsonb;
  v_changed integer;
begin
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture notification trail','A new walk',null);
  v_id:=(v_result->'submission'->>'id')::uuid;
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_original_token:=v_token;
  if exists(select 1 from public.notifications where catalogue_submission_id=v_id) then
    raise exception 'FAIL: submitter received their own submission alert'; end if;

  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  select id into strict v_admin_notice from public.notifications where catalogue_submission_id=v_id
    and notification_type='catalogue_submission_received' and actor_id=v_member and recipient_id=v_admin and read_at is null;
  perform set_config('request.jwt.claim.sub',v_admin2::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id
    and notification_type='catalogue_submission_received' and actor_id=v_member and recipient_id=v_admin2 and read_at is null)<>1 then
    raise exception 'FAIL: second administrator did not receive the suggestion'; end if;
  perform set_config('request.jwt.claim.sub',v_outsider::text,false);
  if exists(select 1 from public.notifications) then raise exception 'FAIL: unrelated account sees notification data'; end if;

  perform set_config('request.jwt.claim.sub',v_member::text,false);
  update public.notifications set read_at=clock_timestamp() where id=v_admin_notice;
  get diagnostics v_changed=row_count;
  if v_changed<>0 then raise exception 'FAIL: member marked another account notification read'; end if;
  begin
    insert into public.notifications(recipient_id,actor_id,notification_type,catalogue_submission_id)
      values(v_member,v_admin,'catalogue_submission_approved',v_id);
    raise exception using errcode='XX000',message='FAIL: forged notification insertion';
  exception when insufficient_privilege then null;
  end;
  -- Editing while pending is not a new submission event.
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture notification trail','Updated details',null,v_id,v_token);
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id)<>1 then
    raise exception 'FAIL: pending edit produced another administrator alert'; end if;
  begin
    perform public.review_catalogue_submission(v_id,v_original_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: stale approval accepted';
  exception when raise_exception then
    if sqlerrm<>'This submission has changed. Refresh and review it again.' then raise; end if;
  end;
  v_result:=public.review_catalogue_submission(v_id,v_token,'request_changes','Add the trailhead.');
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_member::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id
    and notification_type='catalogue_submission_changes_requested' and actor_id=v_admin and recipient_id=v_member and read_at is null)<>1 then
    raise exception 'FAIL: missing request-changes notification'; end if;
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture notification trail','Start at the trailhead',null,v_id,v_token);
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id and notification_type='catalogue_submission_resubmitted'
    and actor_id=v_member and recipient_id=v_admin and read_at is null)<>1 then raise exception 'FAIL: missing resubmission alert'; end if;
  perform set_config('request.jwt.claim.sub',v_admin2::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id and notification_type='catalogue_submission_resubmitted'
    and actor_id=v_member and recipient_id=v_admin2 and read_at is null)<>1 then raise exception 'FAIL: missing second-admin resubmission alert'; end if;
  v_result:=public.review_catalogue_submission(v_id,v_token,'approve_draft','Accepted for editorial review.');
  v_draft:=(v_result->'submission'->>'resulting_activity_id')::uuid;
  if not exists(select 1 from public.activities where id=v_draft and publication_status='draft' and verification_status='unverified' and not is_official_city_list) then
    raise exception 'FAIL: notification workflow altered editorial approval semantics'; end if;
  perform set_config('request.jwt.claim.sub',v_member::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id and notification_type='catalogue_submission_approved'
    and actor_id=v_admin2 and recipient_id=v_member and read_at is null)<>1
    or (select count(*) from public.notifications where catalogue_submission_id=v_id)<>2 then
    raise exception 'FAIL: approval did not reach only the submitter'; end if;
  if exists(select 1 from public.activities where id=v_draft) then raise exception 'FAIL: notification exposed private draft'; end if;
  -- An existing notification cannot be converted to another type, reassigned
  -- or pointed at another submission by the recipient.
  begin
    update public.notifications set notification_type='community_like' where catalogue_submission_id=v_id;
    raise exception using errcode='XX000',message='FAIL: forged notification type';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.notifications set catalogue_submission_id=null where catalogue_submission_id=v_id;
    raise exception using errcode='XX000',message='FAIL: forged notification link';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.notifications set recipient_id=v_outsider where catalogue_submission_id=v_id;
    raise exception using errcode='XX000',message='FAIL: forged recipient';
  exception when insufficient_privilege then null;
  end;

  v_result:=public.save_catalogue_suggestion(v_city,'Fixture notification decline',null,null);
  v_decline:=(v_result->'submission'->>'id')::uuid;
  v_decline_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  perform public.review_catalogue_submission(v_decline,v_decline_token,'decline','Not suitable for this list.');
  perform set_config('request.jwt.claim.sub',v_member::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_decline and notification_type='catalogue_submission_declined'
    and actor_id=v_admin and recipient_id=v_member and read_at is null)<>1 then raise exception 'FAIL: decline notification missing'; end if;
  -- Approval by linking a published canonical entry has the same member
  -- notice and never creates another experience.
  select id into strict v_existing from public.activities where city_id=v_city
    and title='Fixture private garden walk' and publication_status='published';
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture private garden walk',null,null);
  v_link:=(v_result->'submission'->>'id')::uuid;
  v_link_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  perform public.review_catalogue_submission(v_link,v_link_token,'approve_existing','Already published.',v_existing,'Fixture private garden walk');
  perform set_config('request.jwt.claim.sub',v_member::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_link
    and notification_type='catalogue_submission_approved' and actor_id=v_admin and recipient_id=v_member and read_at is null)<>1 then
    raise exception 'FAIL: linked approval did not notify the submitter'; end if;
  update public.notifications set read_at=clock_timestamp()
    where catalogue_submission_id in (v_id,v_decline,v_link) and read_at is null;
  get diagnostics v_changed=row_count;
  if v_changed<>4 or exists(select 1 from public.notifications where catalogue_submission_id in (v_id,v_decline,v_link) and read_at is null) then
    raise exception 'FAIL: member could not mark all own submission notifications read'; end if;

  -- An administrator may suggest something, but only another administrator
  -- is alerted; the author cannot review their own submission.
  perform set_config('request.jwt.claim.sub',v_admin2::text,false);
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture admin notification suggestion',null,null);
  v_own_admin:=(v_result->'submission'->>'id')::uuid;
  if exists(select 1 from public.notifications where catalogue_submission_id=v_own_admin) then raise exception 'FAIL: administrator notified themselves'; end if;
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  if (select count(*) from public.notifications where catalogue_submission_id=v_own_admin and notification_type='catalogue_submission_received'
    and actor_id=v_admin2 and recipient_id=v_admin)<>1 then raise exception 'FAIL: other administrator not notified'; end if;

  -- No profile means an FK-compatible notification cannot be created, but
  -- it must not roll back the legitimate authenticated user's suggestion.
  perform set_config('request.jwt.claim.sub',v_no_profile::text,false);
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture no-profile notification suggestion',null,null);
  v_missing:=(v_result->'submission'->>'id')::uuid;
  if not exists(select 1 from public.catalogue_submissions where id=v_missing and submitter_id=v_no_profile and status='pending') then
    raise exception 'FAIL: missing profile prevented a valid submission'; end if;
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  if exists(select 1 from public.notifications where catalogue_submission_id=v_missing) then raise exception 'FAIL: notification created for missing actor profile'; end if;
end;
$test$;
reset role;

set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  begin
    perform 1 from public.notifications limit 1;
    raise exception using errcode='XX000',message='FAIL: anonymous notification read';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;

do $test$
declare b notification_baseline%rowtype;
begin
  select * into strict b from notification_baseline;
  if (select jsonb_agg(to_jsonb(n) order by n.id) from public.notifications n where catalogue_submission_id is null) is distinct from b.notices
    or (select count(*) from public.notifications where catalogue_submission_id is not null)<>13
    or (select count(*) from public.notifications where notification_type='catalogue_submission_received')<>7
    or (select count(*) from public.notifications where notification_type='catalogue_submission_resubmitted')<>2
    or (select count(*) from public.notifications where notification_type='catalogue_submission_changes_requested')<>1
    or (select count(*) from public.notifications where notification_type='catalogue_submission_approved')<>2
    or (select count(*) from public.notifications where notification_type='catalogue_submission_declined')<>1
    or exists(select 1 from public.notifications where catalogue_submission_id is not null
        and (recipient_id=actor_id or plan_id is not null or post_id is not null or travel_plan_member_id is not null or plan_name is not null)) then
    raise exception 'FAIL: historical notices changed or notification fanout was incorrect';
  end if;
  if (select count(*) from public.activities)<>b.activities+1
    or (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a where publication_status='published') is distinct from b.published
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.completions c) is distinct from b.completions
    or (select jsonb_agg(to_jsonb(c) order by c.user_id,c.city_id) from public.user_city_completions c) is distinct from b.city_achievements
    or (select count(*) from public.list_activities)<>b.saved
    or (select count(*) from public.community_posts)<>b.posts
    or (select count(*) from public.point_transactions)<>b.points
    or (select count(*) from public.travel_plan_activities)<>b.plan_items then
    raise exception 'FAIL: notification workflow modified the public catalogue or other application history';
  end if;
end;
$test$;
select 'PASS: catalogue submission notification fanout, privacy, review transitions and legacy notification compatibility' as result;
