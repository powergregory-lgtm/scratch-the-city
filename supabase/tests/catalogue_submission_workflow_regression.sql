-- Disposable synthetic fixture only, after the actual editorial workflow.
create temp table submission_baseline as
select (select count(*) from public.activities) as activities,
  (select jsonb_agg(to_jsonb(a) order by id) from public.activities a where publication_status='published') as published,
  (select jsonb_agg(to_jsonb(c) order by id) from public.completions c) as completions,
  (select jsonb_agg(to_jsonb(c) order by user_id,city_id) from public.user_city_completions c) as city_achievements,
  (select count(*) from public.list_activities) as saved,
  (select count(*) from public.community_posts) as posts,
  (select count(*) from public.travel_plan_activities) as plan_items,
  (select count(*) from public.point_transactions) as points;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare
  v_member uuid := auth.uid();
  v_admin uuid := '00000000-0000-4000-8000-000000000001';
  v_outsider uuid := '00000000-0000-4000-8000-000000000003';
  v_city uuid := '10000000-0000-4000-8000-000000000001';
  v_other_city uuid := '84000000-0000-4000-8000-000000000001';
  v_id uuid;
  v_duplicate uuid;
  v_decline uuid;
  v_self uuid;
  v_activity uuid;
  v_existing uuid;
  v_wrong_city uuid;
  v_token timestamptz;
  v_original_token timestamptz;
  v_dup_token timestamptz;
  v_decline_token timestamptz;
  v_self_token timestamptz;
  v_result jsonb;
begin
  -- Normal member can propose, but neither choose an editorial outcome nor
  -- create catalogue rows via the suggestion endpoint.
  v_result:=public.save_catalogue_suggestion(v_city,'  Fixture   suggestion river walk  ','A scenic river walk','https://example.test/river');
  v_id:=(v_result->'submission'->>'id')::uuid;
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_original_token:=v_token;
  if v_result->>'success'<>'true' or not exists(select 1 from public.catalogue_submissions
    where id=v_id and submitter_id=v_member and proposed_title='Fixture suggestion river walk'
      and status='pending' and reviewer_id is null and resulting_activity_id is null) then
    raise exception 'FAIL: original suggestion not recorded as pending';
  end if;
  if exists(select 1 from public.activities where title='Fixture suggestion river walk') then
    raise exception 'FAIL: suggestion became public';
  end if;
  begin
    perform public.save_catalogue_suggestion(v_city,'ＦＩＸＴＵＲＥ suggestion  RIVER WALK',null,null);
    raise exception using errcode='XX000',message='FAIL: normalized duplicate active suggestion accepted';
  exception when raise_exception then
    if sqlerrm<>'You already have an active suggestion with this title in this city.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_suggestion(v_city,'Bad site',null,'javascript:alert(1)');
    raise exception using errcode='XX000',message='FAIL: unsafe website protocol accepted';
  exception when raise_exception then
    if sqlerrm not like 'Enter a title%' then raise; end if;
  end;
  begin
    update public.catalogue_submissions set status='approved' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct member approval';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.catalogue_submissions(submitter_id,city_id,proposed_title,status)
      values(v_member,v_city,'Forged submission','approved');
    raise exception using errcode='XX000',message='FAIL: direct insertion bypass';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_catalogue_submission(v_id,v_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: member approved own submission';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',v_outsider::text,false);
  if exists(select 1 from public.catalogue_submissions where id=v_id) then
    raise exception 'FAIL: outsider can read member submission';
  end if;
  begin
    perform public.save_catalogue_suggestion(v_city,'Hijack',null,null,v_id,v_token);
    raise exception using errcode='XX000',message='FAIL: outsider edited another submission';
  exception when raise_exception then
    if sqlerrm<>'This suggestion is not available.' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  if not exists(select 1 from public.catalogue_submissions where id=v_id) then raise exception 'FAIL: admin cannot see queue'; end if;
  begin
    update public.catalogue_submissions set status='approved' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct administrator approval';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_catalogue_submission(v_id,v_token,'request_changes',null);
    raise exception using errcode='XX000',message='FAIL: empty changes explanation';
  exception when raise_exception then
    if sqlerrm<>'Explain what needs to change.' then raise; end if;
  end;
  v_result:=public.review_catalogue_submission(v_id,v_token,'request_changes','Please add the start location.');
  if v_result->'submission'->>'status'<>'changes_requested' then raise exception 'FAIL: changes request status'; end if;
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;

  perform set_config('request.jwt.claim.sub',v_member::text,false);
  if not exists(select 1 from public.catalogue_submissions where id=v_id and review_notes='Please add the start location.'
    and reviewer_id=v_admin and reviewed_at is not null) then raise exception 'FAIL: member cannot see review feedback'; end if;
  begin
    perform public.save_catalogue_suggestion(v_city,'Stale editor',null,null,v_id,v_original_token);
    raise exception using errcode='XX000',message='FAIL: stale member edit accepted';
  exception when raise_exception then
    if sqlerrm<>'This suggestion has changed. Refresh before editing.' then raise; end if;
  end;
  v_original_token:=v_token;
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture suggestion river walk','Start at the river entrance','https://example.test/river',v_id,v_token);
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if not exists(select 1 from public.catalogue_submissions where id=v_id and status='pending'
    and reviewer_id is null and review_notes is null and reviewed_at is null and resulting_activity_id is null
    and proposed_description='Start at the river entrance') then raise exception 'FAIL: resubmission state'; end if;

  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  begin
    perform public.review_catalogue_submission(v_id,v_original_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: stale admin review accepted';
  exception when raise_exception then
    if sqlerrm<>'This submission has changed. Refresh and review it again.' then raise; end if;
  end;
  v_result:=public.review_catalogue_submission(v_id,v_token,'approve_draft','Accepted for editorial review.');
  v_activity:=(v_result->'submission'->>'resulting_activity_id')::uuid;
  v_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  if not exists(select 1 from public.activities where id=v_activity and city_id=v_city and title='Fixture suggestion river walk'
    and description='Start at the river entrance' and website_url='https://example.test/river'
    and publication_status='draft' and verification_status='unverified' and not is_official_city_list
    and verified_by is null and verified_at is null) then raise exception 'FAIL: approval did not create exact private draft'; end if;
  if not exists(select 1 from public.catalogue_submissions where id=v_id and status='approved' and reviewer_id=v_admin
    and resulting_activity_id=v_activity and reviewed_at is not null) then raise exception 'FAIL: approval audit missing'; end if;
  begin
    perform public.review_catalogue_submission(v_id,v_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: repeated approval';
  exception when raise_exception then
    if sqlerrm<>'Only submissions awaiting review can be reviewed.' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub',v_member::text,false);
  if exists(select 1 from public.activities where id=v_activity) then raise exception 'FAIL: approval exposed draft to submitter'; end if;
  begin
    perform public.save_catalogue_suggestion(v_city,'Change approved item',null,null,v_id,v_token);
    raise exception using errcode='XX000',message='FAIL: approved member edit';
  exception when raise_exception then
    if sqlerrm<>'Only pending suggestions or suggestions returned for changes may be edited.' then raise; end if;
  end;
  -- A different member may suggest a different spelling of an existing city
  -- experience; an admin can resolve to the existing canonical entry.
  perform set_config('request.jwt.claim.sub',v_outsider::text,false);
  v_result:=public.save_catalogue_suggestion(v_city,'ＦＩＸＴＵＲＥ suggestion river  walk',null,null);
  v_duplicate:=(v_result->'submission'->>'id')::uuid;
  v_dup_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture decline candidate',null,null);
  v_decline:=(v_result->'submission'->>'id')::uuid;
  v_decline_token:=(v_result->'submission'->>'updated_at')::timestamptz;

  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  begin
    perform public.review_catalogue_submission(v_duplicate,v_dup_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: duplicate draft approval';
  exception when raise_exception then
    if sqlerrm<>'An experience with this title already exists in this city. Review the existing entry instead.' then raise; end if;
  end;
  select id into strict v_wrong_city from public.activities where city_id=v_other_city and title='Fixture private garden walk' and publication_status='published';
  begin
    perform public.review_catalogue_submission(v_duplicate,v_dup_token,'approve_existing',null,v_wrong_city,'Fixture private garden walk');
    raise exception using errcode='XX000',message='FAIL: cross-city linkage';
  exception when raise_exception then
    if sqlerrm<>'Choose a current draft or published experience in the same city.' then raise; end if;
  end;
  begin
    perform public.review_catalogue_submission(v_duplicate,v_dup_token,'approve_existing',null,v_activity,'Old title');
    raise exception using errcode='XX000',message='FAIL: stale existing activity selection';
  exception when raise_exception then
    if sqlerrm<>'Choose a current draft or published experience in the same city.' then raise; end if;
  end;
  v_result:=public.review_catalogue_submission(v_duplicate,v_dup_token,'approve_existing','Already in editorial review.',v_activity,'Fixture suggestion river walk');
  if (v_result->'submission'->>'resulting_activity_id')::uuid is distinct from v_activity then
    raise exception 'FAIL: linked approval did not preserve canonical activity';
  end if;

  -- Resolve a suggestion to an already published entry without changing it.
  select id into strict v_existing from public.activities where city_id=v_city and title='Fixture private garden walk' and publication_status='published';
  perform set_config('request.jwt.claim.sub',v_outsider::text,false);
  v_result:=public.save_catalogue_suggestion(v_city,'fixture  PRIVATE GARDEN WALK',null,null);
  v_duplicate:=(v_result->'submission'->>'id')::uuid;
  v_dup_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  begin
    perform public.review_catalogue_submission(v_duplicate,v_dup_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: duplicate published experience approval';
  exception when raise_exception then
    if sqlerrm<>'An experience with this title already exists in this city. Review the existing entry instead.' then raise; end if;
  end;
  v_result:=public.review_catalogue_submission(v_duplicate,v_dup_token,'approve_existing','Already in the catalogue.',v_existing,'Fixture private garden walk');
  if (v_result->'submission'->>'resulting_activity_id')::uuid is distinct from v_existing then raise exception 'FAIL: existing published link'; end if;

  -- Decline leaves no public experience and records a member-visible reason.
  v_result:=public.review_catalogue_submission(v_decline,v_decline_token,'decline','Not suitable for the catalogue.');
  if not exists(select 1 from public.catalogue_submissions where id=v_decline and status='declined'
    and resulting_activity_id is null and review_notes='Not suitable for the catalogue.') then raise exception 'FAIL: decline state'; end if;
  -- Even an admin cannot self-approve.
  v_result:=public.save_catalogue_suggestion(v_city,'Fixture admin suggestion',null,null);
  v_self:=(v_result->'submission'->>'id')::uuid;
  v_self_token:=(v_result->'submission'->>'updated_at')::timestamptz;
  begin
    perform public.review_catalogue_submission(v_self,v_self_token,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: administrator self-approved';
  exception when raise_exception then
    if sqlerrm<>'You cannot review your own submission.' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',v_outsider::text,false);
  if not exists(select 1 from public.catalogue_submissions where id=v_decline and status='declined'
    and review_notes='Not suitable for the catalogue.') then raise exception 'FAIL: decline feedback invisible'; end if;
end;
$test$;
reset role;

set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  begin
    perform 1 from public.catalogue_submissions limit 1;
    raise exception using errcode='XX000',message='FAIL: anonymous submission read';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_catalogue_suggestion(null,'Anonymous',null,null);
    raise exception using errcode='XX000',message='FAIL: anonymous suggestion';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_catalogue_submission(null,null,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: anonymous review';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;

do $test$
declare b submission_baseline%rowtype;
begin
  select * into strict b from submission_baseline;
  if (select count(*) from public.activities)<>b.activities+1
    or (select jsonb_agg(to_jsonb(a) order by id) from public.activities a where publication_status='published') is distinct from b.published
    or (select jsonb_agg(to_jsonb(c) order by id) from public.completions c) is distinct from b.completions
    or (select jsonb_agg(to_jsonb(c) order by user_id,city_id) from public.user_city_completions c) is distinct from b.city_achievements
    or (select count(*) from public.list_activities)<>b.saved
    or (select count(*) from public.community_posts)<>b.posts
    or (select count(*) from public.travel_plan_activities)<>b.plan_items
    or (select count(*) from public.point_transactions)<>b.points then
    raise exception 'FAIL: suggestion workflow changed public catalogue or unrelated history';
  end if;
end;
$test$;
select 'PASS: member suggestion privacy, resubmission, administrator review and canonical draft safeguards' as result;
