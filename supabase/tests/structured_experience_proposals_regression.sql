-- Synthetic disposable test only. All mutations roll back.
begin;
set role anon;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.save_catalogue_experience_proposal(null,'Anonymous',null,null,null,null,null);
    raise exception using errcode='XX000',message='FAIL: anonymous proposal accepted';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.save_catalogue_experience_proposal(null,'No session',null,null,null,null,null);
    raise exception using errcode='XX000',message='FAIL: no-session proposal accepted';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare
  v_member uuid:='00000000-0000-4000-8000-000000000002';
  v_admin uuid:='00000000-0000-4000-8000-000000000001';
  -- The notification regression intentionally made account 003 a second
  -- administrator and created 004 as an ordinary outsider. Keep that setup.
  v_admin2 uuid:='00000000-0000-4000-8000-000000000003';
  v_other uuid:='00000000-0000-4000-8000-000000000004';
  v_city uuid:='10000000-0000-4000-8000-000000000001';
  v_id uuid;
  v_other_id uuid;
  v_legacy_id uuid;
  v_activity uuid;
  v_token timestamptz;
  v_old_token timestamptz;
  v_other_token timestamptz;
  v_result jsonb;
  v_count bigint;
begin
  if public.is_catalogue_admin() or public.is_catalogue_contributor() then
    raise exception 'FAIL: expected ordinary non-contributor fixture account';
  end if;
  v_result:=public.save_catalogue_experience_proposal(v_city,'  Fixture   structured cafe walk  ',
    'A locally owned cafe stop','https://example.test/cafe','Food & Drink','  12 Test Street  ',35);
  v_id:=(v_result->'submission'->>'id')::uuid;
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_old_token:=v_token;
  if v_result->>'success' is distinct from 'true' or not exists(
      select 1 from public.catalogue_submissions where id=v_id and submitter_id=v_member
        and submission_type='suggestion' and city_id=v_city and status='pending'
        and proposed_title='Fixture structured cafe walk' and proposed_category='Food & Drink'
        and proposed_address='12 Test Street' and proposed_estimated_minutes=35
        and proposed_website_url='https://example.test/cafe' and updated_at=v_token
        and resulting_activity_id is null and reviewer_id is null and proposed_image_url is null) then
    raise exception 'FAIL: structured proposal not saved as private pending suggestion';
  end if;
  if public.is_catalogue_admin() or public.is_catalogue_contributor() then raise exception 'FAIL: proposal granted a role'; end if;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'ＦＩＸＴＵＲＥ structured  CAFE WALK',null,null,null,null,null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'You already have an active suggestion with this title in this city.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_suggestion(v_city,'Fixture structured cafe walk',null,null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'You already have an active suggestion with this title in this city.' then raise; end if;
  end;
  -- Legacy and rich endpoints share the duplicate check and record identity.
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture legacy idea upgraded',null,null);
  v_legacy_id:=(v_result->'submission'->>'id')::uuid;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Fixture legacy idea upgraded',null,null,null,null,null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'You already have an active suggestion with this title in this city.' then raise; end if;
  end;
  v_result:=public.save_catalogue_experience_proposal(v_city,'Fixture legacy idea upgraded',
    'Extra detail',null,'Culture','22 Test Street',60,v_legacy_id,(v_result->'submission'->>'updated_at')::timestamptz);
  if (v_result->'submission'->>'id')::uuid is distinct from v_legacy_id
    or v_result->'submission'->>'proposed_category' is distinct from 'Culture' then
    raise exception 'FAIL: rich edit did not retain legacy identity';
  end if;
  v_result:=public.save_catalogue_experience_proposal(v_city,'Fixture legacy idea upgraded',
    'Quick suggestion',null,null,null,null,v_legacy_id,(v_result->'submission'->>'updated_at')::timestamptz);
  if not exists(select 1 from public.catalogue_submissions where id=v_legacy_id and proposed_category is null
    and proposed_address is null and proposed_estimated_minutes is null and status='pending') then
    raise exception 'FAIL: clearing optional structured fields did not work';
  end if;

  select count(*) into v_count from public.catalogue_submissions where submitter_id=v_member;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Bad category',null,null,'Self-appointed sponsor',null,null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Choose an existing catalogue category, or leave it blank.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Bad address',null,null,null,repeat('x',241),null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Enter an address of at most 240 characters, or leave it blank.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Bad duration',null,null,null,null,0);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Enter a duration of 1–10,080 minutes, or leave it blank.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Bad duration',null,null,null,null,10081);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Enter a duration of 1–10,080 minutes, or leave it blank.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Bad protocol',null,'javascript:alert(1)',null,null,null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Enter a valid http:// or https:// website, or leave it blank.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Bad website',null,'https://user:pass@example.test',null,null,null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Enter a valid http:// or https:// website, or leave it blank.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_experience_proposal('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Bad city',null,null,null,null,null);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Choose an existing catalogue city.' then raise; end if;
  end;
  if (select count(*) from public.catalogue_submissions where submitter_id=v_member)<>v_count then
    raise exception 'FAIL: invalid proposal left partial submission';
  end if;
  begin
    update public.catalogue_submissions set proposed_category='Culture' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct member field write accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_catalogue_submission(v_id,v_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: member self-approved';
  exception when insufficient_privilege then null; end;

  -- The second administrator is specifically allowed to see the queue.
  perform set_config('request.jwt.claim.sub',v_admin2::text,true);
  if not public.is_catalogue_admin() or not exists(select 1 from public.catalogue_submissions where id=v_id) then
    raise exception 'FAIL: second-administrator fixture or queue visibility';
  end if;
  -- An ordinary outsider can suggest the same title without seeing the original.
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  if public.is_catalogue_admin() or public.is_catalogue_contributor() then
    raise exception 'FAIL: privacy fixture requires an ordinary outsider account';
  end if;
  if exists(select 1 from public.catalogue_submissions where id=v_id) then
    raise exception 'FAIL: another member read the private proposal';
  end if;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Hijack',null,null,null,null,null,v_id,v_token);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'This suggestion is not available.' then raise; end if;
  end;
  v_result:=public.save_catalogue_experience_proposal(v_city,'fixture structured CAFE walk',
    'Competing proposal',null,'Outdoors','Different address',15);
  v_other_id:=(v_result->'submission'->>'id')::uuid;
  v_other_token:=(v_result->'submission'->>'updated_at')::timestamptz;

  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  if not public.is_catalogue_admin() then raise exception 'FAIL: expected administrator fixture account'; end if;
  if exists(select 1 from public.activities where city_id=v_city and lower(title)='fixture structured cafe walk') then
    raise exception 'FAIL: pending proposals created a catalogue entry';
  end if;
  if (select count(*) from public.notifications where catalogue_submission_id=v_id and recipient_id=v_admin
      and notification_type='catalogue_submission_received')<>1 then
    raise exception 'FAIL: rich submission notification missing or duplicated';
  end if;
  v_result:=public.review_catalogue_submission(v_id,v_token,'request_changes','Please add a specific location.');
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Fixture structured cafe walk',null,null,null,null,null,v_id,v_old_token);
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'This suggestion has changed. Refresh before editing.' then raise; end if;
  end;
  v_result:=public.save_catalogue_experience_proposal(v_city,'Fixture structured cafe walk',
    'Revised details','https://example.test/cafe','Food & Drink','14 Test Street',45,v_id,v_token);
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if not exists(select 1 from public.catalogue_submissions where id=v_id and status='pending'
    and proposed_category='Food & Drink' and proposed_address='14 Test Street' and proposed_estimated_minutes=45
    and updated_at=v_token and reviewer_id is null and review_notes is null) then
    raise exception 'FAIL: rich resubmission did not restore pending state and fields';
  end if;
  -- Old clients can still edit the text without wiping rich fields.
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture structured cafe walk',
    'Legacy updated description','https://example.test/cafe',v_id,v_token);
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if not exists(select 1 from public.catalogue_submissions where id=v_id
    and proposed_category='Food & Drink' and proposed_address='14 Test Street' and proposed_estimated_minutes=45) then
    raise exception 'FAIL: legacy edit removed structured fields';
  end if;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  if (select count(*) from public.notifications where catalogue_submission_id=v_id and recipient_id=v_admin
      and notification_type='catalogue_submission_resubmitted')<>1 then
    raise exception 'FAIL: resubmission notification missing or duplicated';
  end if;
  v_result:=public.review_catalogue_submission(v_id,v_token,'approve_draft','Ready for editorial review.');
  v_activity:=(v_result->'submission'->>'resulting_activity_id')::uuid;
  if not exists(select 1 from public.activities where id=v_activity and city_id=v_city
    and title='Fixture structured cafe walk' and category='Food & Drink' and address='14 Test Street'
    and estimated_minutes=45 and website_url='https://example.test/cafe'
    and publication_status='draft' and verification_status='unverified' and not is_official_city_list) then
    raise exception 'FAIL: approval did not create private nonofficial draft with structured fields';
  end if;
  begin
    perform public.review_catalogue_submission(v_other_id,v_other_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'An experience with this title already exists in this city. Review the existing entry instead.' then raise; end if;
  end;
  v_result:=public.review_catalogue_submission(v_other_id,v_other_token,'approve_existing',
    'Linked to the canonical entry.',v_activity,'Fixture structured cafe walk');
  if (v_result->'submission'->>'resulting_activity_id')::uuid is distinct from v_activity
    or not exists(select 1 from public.activities where id=v_activity and category='Food & Drink'
      and address='14 Test Street' and estimated_minutes=45 and publication_status='draft' and not is_official_city_list)
    or (select count(*) from public.activities where city_id=v_city and lower(title)='fixture structured cafe walk')<>1 then
    raise exception 'FAIL: duplicate linkage altered canonical content or identity';
  end if;
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  if exists(select 1 from public.activities where id=v_activity) then raise exception 'FAIL: draft visible to member'; end if;
  begin
    perform public.save_catalogue_experience_proposal(v_city,'Edit approved',null,null,null,null,null,v_id,(select updated_at from public.catalogue_submissions where id=v_id));
    raise exception using errcode='XX000',message='FAIL: rejected operation succeeded';
  exception when raise_exception then
    if sqlerrm<>'Only pending suggestions or suggestions returned for changes may be edited.' then raise; end if;
  end;
end;
$test$;
reset role;
rollback;
select 'PASS: structured member proposals, shared duplicate guard, private approval and notification compatibility' as result;
