-- Synthetic disposable regression only; every mutation rolls back.
begin;

-- Model an unresolved under-review item as an authorized fixture seed.
insert into public.catalogue_submissions(id,submitter_id,submission_type,city_id,proposed_title,status)
values ('99200000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',
  'suggestion','10000000-0000-4000-8000-000000000001','Fixture withdrawal under review','under_review');

set role anon;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.manage_own_catalogue_submission(null,null,'withdraw');
    raise exception using errcode='XX000',message='FAIL: anon management accepted';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.manage_own_catalogue_submission(null,null,'withdraw');
    raise exception using errcode='XX000',message='FAIL: unsigned management accepted';
  exception when insufficient_privilege then null; end;
end;
$test$;

do $test$
declare
  v_member uuid:='00000000-0000-4000-8000-000000000002';
  v_admin uuid:='00000000-0000-4000-8000-000000000001';
  v_other uuid:='00000000-0000-4000-8000-000000000004';
  v_city uuid:='10000000-0000-4000-8000-000000000001';
  v_under uuid:='99200000-0000-4000-8000-000000000001';
  v_id uuid;
  v_changes uuid;
  v_declined uuid;
  v_new uuid;
  v_link uuid;
  v_self uuid;
  v_activity uuid;
  v_token timestamptz;
  v_old_token timestamptz;
  v_changes_token timestamptz;
  v_declined_token timestamptz;
  v_new_token timestamptz;
  v_link_token timestamptz;
  v_self_token timestamptz;
  v_result jsonb;
  v_notice_count bigint;
  v_before jsonb;
begin
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  v_result:=public.save_catalogue_experience_proposal(v_city,'Fixture withdrawal lifecycle', 'Keep these private details',
    'https://example.test/withdrawal','Culture','12 Test Street',45);
  v_id:=(v_result->'submission'->>'id')::uuid;
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_old_token:=v_token;
  select to_jsonb(s)-'status'::text-'updated_at'::text into v_before from public.catalogue_submissions s where id=v_id;
  begin
    update public.catalogue_submissions set status='withdrawn' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct withdrawal allowed';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',v_other::text,true);
  if exists(select 1 from public.catalogue_submissions where id=v_id) then raise exception 'FAIL: outsider can read submission'; end if;
  begin
    perform public.manage_own_catalogue_submission(v_id,v_token,'withdraw');
    raise exception using errcode='XX000',message='FAIL: outsider withdrew submission';
  exception when raise_exception then if sqlerrm<>'This submission is not available.' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  select count(*) into v_notice_count from public.notifications where catalogue_submission_id=v_id and recipient_id=v_admin;
  if v_notice_count<>1 then raise exception 'FAIL: missing initial admin notification'; end if;
  begin
    perform public.manage_own_catalogue_submission(v_id,v_token,'withdraw');
    raise exception using errcode='XX000',message='FAIL: admin withdrew another member submission';
  exception when raise_exception then if sqlerrm<>'This submission is not available.' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',v_member::text,true);
  begin
    perform public.manage_own_catalogue_submission(v_id,null,'withdraw');
    raise exception using errcode='XX000',message='FAIL: missing version accepted';
  exception when raise_exception then if sqlerrm<>'This submission has changed. Refresh before managing it.' then raise; end if; end;
  begin
    perform public.manage_own_catalogue_submission(v_id,v_token-interval '1 second','withdraw');
    raise exception using errcode='XX000',message='FAIL: stale version accepted';
  exception when raise_exception then if sqlerrm<>'This submission has changed. Refresh before managing it.' then raise; end if; end;
  begin
    perform public.manage_own_catalogue_submission(v_id,v_token,'dismiss');
    raise exception using errcode='XX000',message='FAIL: active submission dismissed';
  exception when raise_exception then if sqlerrm<>'Only visible declined or withdrawn submissions can be dismissed.' then raise; end if; end;
  v_result:=public.manage_own_catalogue_submission(v_id,v_token,'withdraw');
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if v_result->>'success' is distinct from 'true' or v_result->'submission'->>'status' is distinct from 'withdrawn'
    or v_token=v_old_token or (select to_jsonb(s)-'status'::text-'updated_at'::text from public.catalogue_submissions s where id=v_id) is distinct from v_before then
    raise exception 'FAIL: withdrawal changed unrelated details or did not preserve identity';
  end if;

  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id and recipient_id=v_admin)<>v_notice_count then
    raise exception 'FAIL: withdrawal altered notifications';
  end if;
  begin
    perform public.review_catalogue_submission(v_id,v_old_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: stale review accepted';
  exception when raise_exception then if sqlerrm<>'This submission has changed. Refresh and review it again.' then raise; end if; end;
  begin
    perform public.review_catalogue_submission(v_id,v_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: withdrawn submission approved';
  exception when raise_exception then if sqlerrm<>'Only submissions awaiting review can be reviewed.' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',v_member::text,true);
  v_result:=public.manage_own_catalogue_submission(v_id,v_token,'dismiss');
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if not exists(select 1 from public.catalogue_submissions where id=v_id and status='withdrawn' and dismissed_at is not null and updated_at=v_token) then
    raise exception 'FAIL: dismissal changed status or lost record';
  end if;
  v_result:=public.manage_own_catalogue_submission(v_id,v_token,'restore');
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if not exists(select 1 from public.catalogue_submissions where id=v_id and status='withdrawn' and dismissed_at is null and updated_at=v_token) then
    raise exception 'FAIL: restore reopened withdrawn submission';
  end if;
  -- Withdrawal releases the active-title guard; the old record remains.
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture withdrawal lifecycle',null,null);
  if (v_result->'submission'->>'id')::uuid=v_id then raise exception 'FAIL: withdrawal reused old record'; end if;
  v_result:=public.manage_own_catalogue_submission(v_under,(select updated_at from public.catalogue_submissions where id=v_under),'withdraw');
  if v_result->'submission'->>'status' is distinct from 'withdrawn' then raise exception 'FAIL: under-review withdrawal refused'; end if;

  v_result:=public.save_catalogue_suggestion(v_city,'Fixture withdrawal changes requested',null,null);
  v_changes:=(v_result->'submission'->>'id')::uuid;
  v_changes_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture withdrawal declined',null,null);
  v_declined:=(v_result->'submission'->>'id')::uuid;
  v_declined_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture approval route new draft',null,null);
  v_new:=(v_result->'submission'->>'id')::uuid;
  v_new_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture approval route alternative title',null,null);
  v_link:=(v_result->'submission'->>'id')::uuid;
  v_link_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  v_result:=public.review_catalogue_submission(v_changes,v_changes_token,'request_changes','More detail please.');
  v_changes_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_result:=public.review_catalogue_submission(v_declined,v_declined_token,'decline','Not a suitable experience.');
  v_declined_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_result:=public.review_catalogue_submission(v_new,v_new_token,'approve_draft');
  v_activity:=(v_result->'submission'->>'resulting_activity_id')::uuid;
  v_new_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if v_result->'submission'->>'approval_action' is distinct from 'approve_draft'
    or not exists(select 1 from public.activities where id=v_activity and publication_status='draft' and verification_status='unverified' and not is_official_city_list) then
    raise exception 'FAIL: draft approval route incorrect';
  end if;
  select to_jsonb(a) into v_before from public.activities a where id=v_activity;
  v_result:=public.review_catalogue_submission(v_link,v_link_token,'approve_existing',null,v_activity,'Fixture approval route new draft');
  if v_result->'submission'->>'approval_action' is distinct from 'approve_existing'
    or (v_result->'submission'->>'resulting_activity_id')::uuid is distinct from v_activity
    or (select to_jsonb(a) from public.activities a where id=v_activity) is distinct from v_before
    or exists(select 1 from public.activities where city_id=v_city and title='Fixture approval route alternative title') then
    raise exception 'FAIL: linked approval did not preserve canonical identity';
  end if;

  -- Sole admin can withdraw their own pending suggestion, but still cannot self-review.
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture own admin submission',null,null);
  v_self:=(v_result->'submission'->>'id')::uuid;
  v_self_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  begin
    perform public.review_catalogue_submission(v_self,v_self_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: self review accepted';
  exception when raise_exception then if sqlerrm<>'You cannot review your own submission.' then raise; end if; end;
  v_result:=public.manage_own_catalogue_submission(v_self,v_self_token,'withdraw');
  if v_result->'submission'->>'status' is distinct from 'withdrawn' then raise exception 'FAIL: admin could not withdraw own submission'; end if;

  perform set_config('request.jwt.claim.sub',v_member::text,true);
  v_result:=public.manage_own_catalogue_submission(v_changes,v_changes_token,'withdraw');
  if not exists(select 1 from public.catalogue_submissions where id=v_changes and status='withdrawn' and reviewer_id=v_admin and review_notes='More detail please.') then
    raise exception 'FAIL: changes-requested withdrawal lost review feedback';
  end if;
  v_result:=public.manage_own_catalogue_submission(v_declined,v_declined_token,'dismiss');
  if not exists(select 1 from public.catalogue_submissions where id=v_declined and status='declined' and dismissed_at is not null and review_notes='Not a suitable experience.') then
    raise exception 'FAIL: declined dismissal lost history';
  end if;
  begin
    perform public.manage_own_catalogue_submission(v_new,v_new_token,'withdraw');
    raise exception using errcode='XX000',message='FAIL: approved submission withdrawn';
  exception when raise_exception then if sqlerrm<>'Only unresolved submissions can be withdrawn.' then raise; end if; end;
  begin
    perform public.manage_own_catalogue_submission(v_new,v_new_token,'dismiss');
    raise exception using errcode='XX000',message='FAIL: approved submission dismissed';
  exception when raise_exception then if sqlerrm<>'Only visible declined or withdrawn submissions can be dismissed.' then raise; end if; end;
  if exists(select 1 from public.activities where id=v_activity) then raise exception 'FAIL: draft exposed to member'; end if;
  if (select count(*) from public.notifications where catalogue_submission_id in (v_new,v_link) and recipient_id=v_member and notification_type='catalogue_submission_approved')<>2 then
    raise exception 'FAIL: approval notification compatibility';
  end if;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  if not exists(select 1 from public.catalogue_submissions where id=v_declined and dismissed_at is not null) then
    raise exception 'FAIL: dismissal hid administrator record';
  end if;
end;
$test$;
reset role;
rollback;
select 'PASS: owner withdrawal and reversible dismissal, stale review protection, approval route and canonical history' as result;
