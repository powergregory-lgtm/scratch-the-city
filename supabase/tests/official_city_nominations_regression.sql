-- Disposable database only. All fixture mutations roll back.
begin;
insert into public.activities(id,city_id,title,publication_status,verification_status,is_official_city_list,verified_by,verified_at)
values
  ('99300000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Nomination fixture 001','published','unverified',false,null,null),
  ('99300000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Nomination fixture 002','published','verified',false,'00000000-0000-4000-8000-000000000001',now()),
  ('99300000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Nomination fixture 003','draft','unverified',false,null,null),
  ('99300000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','Nomination fixture 004','published','verified',true,'00000000-0000-4000-8000-000000000001',now()),
  ('99300000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','Nomination fixture 005','published','verified',false,'00000000-0000-4000-8000-000000000001',now()),
  ('99300000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000001','Nomination fixture 006','archived','unverified',false,null,null),
  ('99300000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000001','Nomination fixture 007','published','verified',false,'00000000-0000-4000-8000-000000000001',now());

set role anon;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.save_official_nomination(null,'Reason');
    raise exception using errcode='XX000',message='FAIL: anonymous nomination';
  exception when insufficient_privilege then null; end;
  begin
    perform public.withdraw_official_nomination(null,null);
    raise exception using errcode='XX000',message='FAIL: anonymous withdrawal';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_official_nomination(null,null,'decline','Reason');
    raise exception using errcode='XX000',message='FAIL: anonymous review';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.catalogue_official_nominations;
    raise exception using errcode='XX000',message='FAIL: anonymous read';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.catalogue_official_nomination_events;
    raise exception using errcode='XX000',message='FAIL: anonymous history read';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.save_official_nomination(null,'Reason');
    raise exception using errcode='XX000',message='FAIL: unsigned nomination';
  exception when insufficient_privilege then null; end;
end;
$test$;

do $test$
declare
  v_admin uuid:='00000000-0000-4000-8000-000000000001';
  v_member uuid:='00000000-0000-4000-8000-000000000002';
  v_other uuid:='00000000-0000-4000-8000-000000000004';
  v_city uuid:='10000000-0000-4000-8000-000000000001';
  v_a uuid:='99300000-0000-4000-8000-000000000001';
  v_b uuid:='99300000-0000-4000-8000-000000000002';
  v_c uuid:='99300000-0000-4000-8000-000000000003';
  v_d uuid:='99300000-0000-4000-8000-000000000004';
  v_e uuid:='99300000-0000-4000-8000-000000000005';
  v_f uuid:='99300000-0000-4000-8000-000000000006';
  v_g uuid:='99300000-0000-4000-8000-000000000007';
  v_bad uuid;
  v_id uuid;
  v_token timestamptz;
  v_old_token timestamptz;
  v_result jsonb;
  v_expected jsonb;
  v_stale jsonb;
  v_before jsonb;
  v_history jsonb;
begin
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  foreach v_bad in array array[v_c,v_d,v_f] loop
  begin
    perform public.save_official_nomination(v_bad,'Not eligible');
    raise exception using errcode='XX000',message='FAIL: ineligible experience nominated';
  exception when raise_exception then if sqlerrm<>'Only a published experience outside the official city list can be nominated.' then raise; end if; end;
  end loop;
  begin
    -- Use actual whitespace characters, not literal backslash escapes.
    perform public.save_official_nomination(v_a,chr(10)||chr(9));
    raise exception using errcode='XX000',message='FAIL: blank reason';
  exception when raise_exception then if sqlerrm<>'Explain why the experience deserves official recognition (1–2000 characters).' then raise; end if; end;
  begin
    perform public.save_official_nomination(v_a,repeat('x',2001));
    raise exception using errcode='XX000',message='FAIL: oversized reason';
  exception when raise_exception then if sqlerrm<>'Explain why the experience deserves official recognition (1–2000 characters).' then raise; end if; end;
  v_result:=public.save_official_nomination(v_a,'A distinctive local experience');
  v_id:=(v_result->'nomination'->>'id')::uuid;
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  if v_result->'nomination'->>'city_id' is distinct from v_city::text
    or v_result->'nomination'->>'activity_id' is distinct from v_a::text
    or v_result->'nomination'->>'activity_title' is distinct from 'Nomination fixture 001'
    or (select count(*) from public.catalogue_official_nomination_events where nomination_id=v_id)<>1 then
    raise exception 'FAIL: canonical identity or initial history missing';
  end if;
  begin
    update public.catalogue_official_nominations set status='accepted' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct nomination update';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.catalogue_official_nomination_events where nomination_id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct history delete';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.catalogue_official_nominations default values;
    raise exception using errcode='XX000',message='FAIL: direct nomination insert';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_official_nomination(v_id,v_token,'decline','Reason');
    raise exception using errcode='XX000',message='FAIL: member review';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  if exists(select 1 from public.catalogue_official_nominations where id=v_id)
    or exists(select 1 from public.catalogue_official_nomination_events where nomination_id=v_id) then
    raise exception 'FAIL: unrelated member sees private nomination or audit history';
  end if;
  begin
    perform public.save_official_nomination(v_a,'Duplicate');
    raise exception using errcode='XX000',message='FAIL: duplicate active nomination';
  exception when raise_exception then if sqlerrm<>'This experience already has an active nomination.' then raise; end if; end;
  begin
    perform public.withdraw_official_nomination(v_id,v_token);
    raise exception using errcode='XX000',message='FAIL: outsider withdrawal';
  exception when raise_exception then if sqlerrm<>'This nomination is not available.' then raise; end if; end;
  begin
    perform public.save_official_nomination(v_a,'Changed by outsider',v_id,v_token);
    raise exception using errcode='XX000',message='FAIL: outsider edit';
  exception when raise_exception then if sqlerrm<>'This nomination is not available.' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  v_old_token:=v_token;
  v_result:=public.save_official_nomination(v_a,'More detail',v_id,v_token);
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  begin
    perform public.save_official_nomination(v_a,'Stale change',v_id,v_old_token);
    raise exception using errcode='XX000',message='FAIL: stale member edit';
  exception when raise_exception then if sqlerrm<>'This nomination has changed. Refresh before editing.' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  if not exists(select 1 from public.catalogue_official_nominations where id=v_id)
    or (select count(*) from public.catalogue_official_nomination_events where nomination_id=v_id)<>2 then
    raise exception 'FAIL: administrator queue or history missing';
  end if;
  begin
    perform public.review_official_nomination(v_id,v_old_token,'decline','Stale');
    raise exception using errcode='XX000',message='FAIL: stale review';
  exception when raise_exception then if sqlerrm<>'This nomination has changed. Refresh and review it again.' then raise; end if; end;
  begin
    perform public.review_official_nomination(v_id,v_token,'request_changes',' ');
    raise exception using errcode='XX000',message='FAIL: empty review notes';
  exception when raise_exception then if sqlerrm<>'Record a reason for the decision (1–2000 characters).' then raise; end if; end;
  begin
    perform public.withdraw_official_nomination(v_id,v_token);
    raise exception using errcode='XX000',message='FAIL: administrator withdrawal of another member request';
  exception when raise_exception then if sqlerrm<>'This nomination is not available.' then raise; end if; end;
  v_result:=public.review_official_nomination(v_id,v_token,'request_changes','Please explain local importance');
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  if v_result->'nomination'->>'status' is distinct from 'changes_requested' then raise exception 'FAIL: changes state missing'; end if;
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  begin
    perform public.save_official_nomination(v_a,'Duplicate during changes');
    raise exception using errcode='XX000',message='FAIL: duplicate during changes requested';
  exception when raise_exception then if sqlerrm<>'This experience already has an active nomination.' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  if not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=v_id and action='request_changes' and note='Please explain local importance') then
    raise exception 'FAIL: owner cannot read reviewer feedback';
  end if;
  v_result:=public.save_official_nomination(v_a,'Important local tradition',v_id,v_token);
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  if v_result->'nomination'->>'status' is distinct from 'pending' or
    v_result->'nomination'->>'review_notes' is not null or
    not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=v_id and action='request_changes')
    or not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=v_id and action='resubmit') then
    raise exception 'FAIL: resubmission did not preserve review history';
  end if;
  select jsonb_build_array(
    (select coalesce(jsonb_agg(to_jsonb(c) order by c.id),'[]'::jsonb) from public.completions c where c.user_id=v_member),
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) from public.point_transactions p where p.user_id=v_member),
    (select coalesce(jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text),'[]'::jsonb) from public.user_city_completions c where c.user_id=v_member)
    ) into v_history;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  select jsonb_build_object('city_id',a.city_id,'title',a.title,'description',a.description,
    'category',a.category,'estimated_minutes',a.estimated_minutes,'address',a.address,'website_url',a.website_url,
    'image_url',a.image_url,'publication_status',a.publication_status,'verification_status',a.verification_status,
    'is_official_city_list',a.is_official_city_list) into v_expected from public.activities a where a.id=v_a;
  v_stale:=v_expected;
  begin
    perform public.review_official_nomination(v_id,v_token,'accept','Ready',v_expected);
    raise exception using errcode='XX000',message='FAIL: unverified nomination accepted';
  exception when raise_exception then if sqlerrm<>'Only a verified published experience outside the official list can be added.' then raise; end if; end;
  if (select status from public.catalogue_official_nominations where id=v_id)<>'pending'
    or (select is_official_city_list from public.activities where id=v_a) then
    raise exception 'FAIL: failed review changed nomination or activity';
  end if;
  perform public.apply_catalogue_editorial_action(v_a,'verify',v_expected);
  select jsonb_build_object('city_id',a.city_id,'title',a.title,'description',a.description,
    'category',a.category,'estimated_minutes',a.estimated_minutes,'address',a.address,'website_url',a.website_url,
    'image_url',a.image_url,'publication_status',a.publication_status,'verification_status',a.verification_status,
    'is_official_city_list',a.is_official_city_list) into v_expected from public.activities a where a.id=v_a;
  begin
    perform public.review_official_nomination(v_id,v_token,'accept','Ready',v_stale);
    raise exception using errcode='XX000',message='FAIL: stale activity accepted';
  exception when raise_exception then if sqlerrm<>'This experience has changed. Refresh and review it before continuing.' then raise; end if; end;
  select to_jsonb(a)-'is_official_city_list'::text into v_before from public.activities a where a.id=v_a;
  v_result:=public.review_official_nomination(v_id,v_token,'accept','Verified and editorially approved',v_expected);
  if v_result->'nomination'->>'status' is distinct from 'accepted'
    or v_result->'nomination'->>'official_action' is distinct from 'added_official'
    or not (select is_official_city_list from public.activities where id=v_a)
    or (select to_jsonb(a)-'is_official_city_list'::text from public.activities a where a.id=v_a) is distinct from v_before
    or not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=v_id and action='accept' and official_action='added_official') then
    raise exception 'FAIL: acceptance did not preserve canonical activity and audit';
  end if;
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  if v_history is distinct from jsonb_build_array(
    (select coalesce(jsonb_agg(to_jsonb(c) order by c.id),'[]'::jsonb) from public.completions c where c.user_id=v_member),
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) from public.point_transactions p where p.user_id=v_member),
    (select coalesce(jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text),'[]'::jsonb) from public.user_city_completions c where c.user_id=v_member)
  ) then raise exception 'FAIL: existing member history changed'; end if;
  -- Decline leaves published Off Grid experience untouched.
  v_result:=public.save_official_nomination(v_b,'Local recommendation');
  v_id:=(v_result->'nomination'->>'id')::uuid;
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  select to_jsonb(a) into v_before from public.activities a where a.id=v_b;
  v_result:=public.review_official_nomination(v_id,v_token,'decline','Keep in Off Grid');
  if v_result->'nomination'->>'status' is distinct from 'declined' or
    (select to_jsonb(a) from public.activities a where a.id=v_b) is distinct from v_before then
    raise exception 'FAIL: decline changed canonical activity';
  end if;
  -- Withdrawal frees the shared active slot, retains request history.
  perform set_config('request.jwt.claim.sub',v_member::text,true);
  v_result:=public.save_official_nomination(v_e,'Original nomination');
  v_id:=(v_result->'nomination'->>'id')::uuid;
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  begin
    perform public.withdraw_official_nomination(v_id,v_token-interval '1 second');
    raise exception using errcode='XX000',message='FAIL: stale withdrawal';
  exception when raise_exception then if sqlerrm<>'This nomination has changed. Refresh before withdrawing.' then raise; end if; end;
  v_result:=public.withdraw_official_nomination(v_id,v_token);
  if v_result->'nomination'->>'status' is distinct from 'withdrawn' or not exists(
    select 1 from public.catalogue_official_nomination_events where nomination_id=v_id and action='withdraw') then
    raise exception 'FAIL: withdrawal history missing';
  end if;
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  v_result:=public.save_official_nomination(v_e,'New nomination');
  v_id:=(v_result->'nomination'->>'id')::uuid;
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  select jsonb_build_object('city_id',a.city_id,'title',a.title,'description',a.description,
    'category',a.category,'estimated_minutes',a.estimated_minutes,'address',a.address,'website_url',a.website_url,
    'image_url',a.image_url,'publication_status',a.publication_status,'verification_status',a.verification_status,
    'is_official_city_list',a.is_official_city_list) into v_expected from public.activities a where a.id=v_e;
  perform public.apply_catalogue_editorial_action(v_e,'add_official',v_expected);
  select jsonb_build_object('city_id',a.city_id,'title',a.title,'description',a.description,
    'category',a.category,'estimated_minutes',a.estimated_minutes,'address',a.address,'website_url',a.website_url,
    'image_url',a.image_url,'publication_status',a.publication_status,'verification_status',a.verification_status,
    'is_official_city_list',a.is_official_city_list) into v_expected from public.activities a where a.id=v_e;
  select to_jsonb(a) into v_before from public.activities a where a.id=v_e;
  v_result:=public.review_official_nomination(v_id,v_token,'accept','Already on official list',v_expected);
  if v_result->'nomination'->>'official_action' is distinct from 'already_official'
    or (select to_jsonb(a) from public.activities a where a.id=v_e) is distinct from v_before then
    raise exception 'FAIL: independently added activity mutated or approval misrepresented';
  end if;
  -- A catalogue administrator can directly edit, but cannot review own nomination.
  v_result:=public.save_official_nomination(v_g,'Admin member nomination');
  v_id:=(v_result->'nomination'->>'id')::uuid;
  v_token:=(v_result->'nomination'->>'updated_at')::timestamptz;
  begin
    perform public.review_official_nomination(v_id,v_token,'decline','Own review');
    raise exception using errcode='XX000',message='FAIL: self-review';
  exception when raise_exception then if sqlerrm<>'You cannot review your own nomination.' then raise; end if; end;
end;
$test$;
reset role;
rollback;
select 'PASS: canonical official nominations, private audit, duplicate protection, review and history safeguards' as result;
