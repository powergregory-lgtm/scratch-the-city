-- Disposable synthetic fixture only, after collection draft regression.
-- The runner opens a fresh psql connection for each file; a session
-- setting created by the preceding regression cannot cross that boundary.
-- Resolve exactly the synthetic draft that suite created and validate its
-- identity/order before initializing this connection's setting.
do $fixture$
declare v_id uuid;
begin
  select id into strict v_id from public.catalogue_collections
    where title='Fixture revised collection' and publication_status='draft'
      and verification_status='unverified' and verified_at is null and verified_by is null
      and created_by='00000000-0000-4000-8000-000000000001'::uuid;
  if (select array_agg(activity_id order by position,activity_id) from public.catalogue_collection_activities where collection_id=v_id)
    is distinct from array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid] then
    raise exception 'FAIL: expected previous synthetic collection draft and ordered links';
  end if;
  perform set_config('stc.test_collection_id',v_id::text,false);
end;
$fixture$;
insert into public.catalogue_collections(id,title,publication_status)
values('89000000-0000-4000-8000-000000000001','Fixture empty collection editorial','draft'),
 ('89000000-0000-4000-8000-000000000002','Fixture unavailable collection editorial','draft'),
 ('89000000-0000-4000-8000-000000000003','Fixture bad collection order','draft');
insert into public.catalogue_collection_activities(collection_id,activity_id,position)
values('89000000-0000-4000-8000-000000000002','87000000-0000-4000-8000-000000000008',1),
 ('89000000-0000-4000-8000-000000000003','87000000-0000-4000-8000-000000000002',2);
create temp table collection_editorial_baseline as select
 public.fixture_published_edit_history() as histories,
 (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a) as activities,
 (select jsonb_agg(to_jsonb(e) order by e.id) from public.catalogue_activity_edits e) as audit,
 (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c
  where id not in (current_setting('stc.test_collection_id')::uuid,'86000000-0000-4000-8000-000000000003'::uuid)) as other_collections;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.test_collection_id')::uuid;
begin
  begin
    perform public.read_catalogue_collection_editorial_review(v_id);
    raise exception using errcode='XX000',message='FAIL: member reads editorial review';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_catalogue_collection_editorial_action(v_id,'publish','{}');
    raise exception using errcode='XX000',message='FAIL: member publishes collection';
  exception when insufficient_privilege then null; end;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
 v_id uuid:=current_setting('stc.test_collection_id')::uuid;
 v_original jsonb:=public.read_catalogue_collection_editorial_review(v_id);
 v_result jsonb;
 v_verified jsonb;
 v_attempt record;
begin
  if v_original->'collection'->>'publication_status'<>'draft' or jsonb_array_length(v_original->'links')<>2 then
    raise exception 'FAIL: wrong initial draft review';
  end if;
  begin
    update public.catalogue_collections set publication_status='published' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct admin publication';
  exception when insufficient_privilege then null; end;
  for v_attempt in select * from (values
    ('89000000-0000-4000-8000-000000000001'::uuid,'Add at least one published experience before verification or publication.'),
    ('89000000-0000-4000-8000-000000000002'::uuid,'Every collection experience must be published. Resolve unavailable items before continuing.'),
    ('89000000-0000-4000-8000-000000000003'::uuid,'Collection positions must be unique and consecutive starting at one.')
  ) as x(id,expected_error) loop
    begin
      perform public.apply_catalogue_collection_editorial_action(v_attempt.id,'verify',public.read_catalogue_collection_editorial_review(v_attempt.id));
      raise exception using errcode='XX000',message='FAIL: invalid collection verified';
    exception when raise_exception then
      if sqlerrm<>v_attempt.expected_error then raise; end if;
    end;
  end loop;
  begin
    perform public.apply_catalogue_collection_editorial_action(v_id,'publish',v_original);
    raise exception using errcode='XX000',message='FAIL: unverified collection published';
  exception when raise_exception then
    if sqlerrm<>'Only a verified private collection draft can be published.' then raise; end if;
  end;
  begin
    perform public.apply_catalogue_collection_editorial_action(v_id,'verify',jsonb_set(v_original,'{links,0,activity,title}',to_jsonb('Stale reviewed activity'::text)));
    raise exception using errcode='XX000',message='FAIL: stale canonical review verified';
  exception when raise_exception then
    if sqlerrm<>'This collection or its experiences changed. Refresh and review before continuing.' then raise; end if;
  end;
  v_result:=public.apply_catalogue_collection_editorial_action(v_id,'verify',v_original);
  v_verified:=v_result->'snapshot';
  if v_result->>'success' is distinct from 'true' or v_verified->'collection'->>'verification_status' is distinct from 'verified'
    or v_verified->'collection'->>'publication_status' is distinct from 'draft'
    or v_verified->'collection'->>'verified_by' is distinct from auth.uid()::text
    or v_verified->'collection'->>'verified_at' is null
    or v_verified->'links' is distinct from v_original->'links' then
    raise exception 'FAIL: verification did not retain private status, checklist and reviewer';
  end if;
  begin
    perform public.save_catalogue_collection_draft(v_id,'{}','Invalid edit',null,null,array[]::uuid[]);
    raise exception using errcode='XX000',message='FAIL: verified collection still editable';
  exception when raise_exception then
    if sqlerrm<>'Only private, unverified collection drafts can be edited.' then raise; end if;
  end;
  begin
    perform public.apply_catalogue_collection_editorial_action(v_id,'publish',v_original);
    raise exception using errcode='XX000',message='FAIL: stale publication review';
  exception when raise_exception then
    if sqlerrm<>'This collection or its experiences changed. Refresh and review before continuing.' then raise; end if;
  end;
  -- A private verified draft must not stop an independent experience being
  -- archived, but that change must block publication until resolved.
  begin
    perform public.apply_catalogue_lifecycle_action('87000000-0000-4000-8000-000000000007','archive',
      public.fixture_editorial_expected('87000000-0000-4000-8000-000000000007'),'Temporary fixture closure');
    begin
      perform public.apply_catalogue_collection_editorial_action(v_id,'publish',public.read_catalogue_collection_editorial_review(v_id));
      raise exception using errcode='XX000',message='FAIL: verified draft with archived member published';
    exception when raise_exception then
      if sqlerrm<>'Every collection experience must be published. Resolve unavailable items before continuing.' then raise; end if;
    end;
    if public.apply_catalogue_collection_editorial_action(v_id,'return_to_review',public.read_catalogue_collection_editorial_review(v_id))->'snapshot'->'collection'->>'verification_status' is distinct from 'unverified' then
      raise exception 'FAIL: unavailable verified draft cannot return for repair';
    end if;
    raise exception using errcode='Z0001',message='Rollback temporary fixture closure';
  exception when sqlstate 'Z0001' then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.test_collection_id')::uuid;
begin
  if exists(select 1 from public.catalogue_collections where id=v_id)
    or exists(select 1 from public.catalogue_collection_activities where collection_id=v_id) then
    raise exception 'FAIL: verified private collection became public';
  end if;
  begin
    insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
    raise exception using errcode='XX000',message='FAIL: verified draft saved by member';
  exception when insufficient_privilege then null; end;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare v_id uuid:=current_setting('stc.test_collection_id')::uuid;
 v_legacy uuid:='86000000-0000-4000-8000-000000000003';
 v_snapshot jsonb;
 v_after jsonb;
 v_before jsonb;
begin
  v_before:=public.read_catalogue_collection_editorial_review(v_id);
  v_snapshot:=public.apply_catalogue_collection_editorial_action(v_id,'return_to_review',v_before)->'snapshot';
  if v_snapshot->'collection'->>'verification_status' is distinct from 'unverified'
    or v_snapshot->'collection'->>'publication_status' is distinct from 'draft'
    or v_snapshot->'collection'->>'verified_at' is not null or v_snapshot->'collection'->>'verified_by' is not null
    or v_snapshot->'links' is distinct from v_before->'links'
    or public.read_catalogue_collection_draft(v_id)->'collection'->>'id' is distinct from v_id::text then
    raise exception 'FAIL: verified draft not returned safely to editing';
  end if;
  v_snapshot:=public.apply_catalogue_collection_editorial_action(v_id,'verify',v_snapshot)->'snapshot';
  v_after:=public.apply_catalogue_collection_editorial_action(v_id,'publish',v_snapshot)->'snapshot';
  if v_after->'collection'->>'publication_status' is distinct from 'published'
    or v_after->'collection'->>'verification_status' is distinct from 'verified'
    or v_after->'collection'->'verified_at' is distinct from v_snapshot->'collection'->'verified_at'
    or v_after->'collection'->'verified_by' is distinct from v_snapshot->'collection'->'verified_by'
    or v_after->'collection'->>'id' is distinct from v_id::text
    or v_after->'links' is distinct from v_snapshot->'links' then
    raise exception 'FAIL: publication changed identity, checklist or verification audit';
  end if;
  begin
    perform public.apply_catalogue_collection_editorial_action(v_id,'return_to_review',v_after);
    raise exception using errcode='XX000',message='FAIL: published collection returned to editable state';
  exception when raise_exception then
    if sqlerrm<>'Only a verified private collection draft can return to editing.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_collection_draft(v_id,'{}','Invalid edit',null,null,array[]::uuid[]);
    raise exception using errcode='XX000',message='FAIL: published collection still editable';
  exception when raise_exception then
    if sqlerrm<>'Only private, unverified collection drafts can be edited.' then raise; end if;
  end;

  -- A legacy published/unverified collection may be reviewed in place without
  -- altering its checklist, member saves or previously earned achievement.
  v_snapshot:=public.read_catalogue_collection_editorial_review(v_legacy);
  v_after:=public.apply_catalogue_collection_editorial_action(v_legacy,'verify',v_snapshot)->'snapshot';
  if v_after->'collection'->>'publication_status' is distinct from 'published'
    or v_after->'collection'->>'verification_status' is distinct from 'verified'
    or v_after->'links' is distinct from v_snapshot->'links' then
    raise exception 'FAIL: legacy published verification changed availability or items';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.test_collection_id')::uuid;
 v_result jsonb;
begin
  if not exists(select 1 from public.catalogue_collections where id=v_id and publication_status='published' and verification_status='verified')
    or (select count(*) from public.catalogue_collection_activities where collection_id=v_id)<>2 then
    raise exception 'FAIL: published collection or complete checklist not discoverable';
  end if;
  if public.confirm_collection_completion('86000000-0000-4000-8000-000000000003')->>'success' is distinct from 'true' then
    raise exception 'FAIL: previously earned collection lost';
  end if;
  -- Exercise the real member save/progress/achievement workflow, then roll
  -- back this subtransaction so the baseline member rows remain untouched.
  begin
    insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
    begin
      perform public.confirm_collection_completion(v_id);
      raise exception using errcode='XX000',message='FAIL: incomplete collection confirmed';
    exception when raise_exception then
      if sqlerrm<>'Complete every experience in this collection before confirming it.' then raise; end if;
    end;
    perform public.complete_experience('87000000-0000-4000-8000-000000000007');
    v_result:=public.confirm_collection_completion(v_id);
    if v_result->>'success' is distinct from 'true' or v_result->>'completed_item_count' is distinct from '2' then
      raise exception 'FAIL: newly published collection could not earn achievement';
    end if;
    raise exception using errcode='Z0001',message='Rollback successful synthetic member smoke test';
  exception when sqlstate 'Z0001' then null; end;
end;
$test$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
declare v_id uuid:=current_setting('stc.test_collection_id')::uuid;
begin
  if not exists(select 1 from public.catalogue_collections where id=v_id and publication_status='published')
    or (select count(*) from public.catalogue_collection_activities where collection_id=v_id)<>2 then
    raise exception 'FAIL: anon published collection visibility';
  end if;
  begin
    perform public.read_catalogue_collection_editorial_review(v_id);
    raise exception using errcode='XX000',message='FAIL: anon editorial read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_catalogue_collection_editorial_action(v_id,'verify','{}');
    raise exception using errcode='XX000',message='FAIL: anon editorial action';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
do $test$
declare b collection_editorial_baseline%rowtype;
begin
  select * into strict b from collection_editorial_baseline;
  if public.fixture_published_edit_history() is distinct from b.histories
    or (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a) is distinct from b.activities
    or (select jsonb_agg(to_jsonb(e) order by e.id) from public.catalogue_activity_edits e) is distinct from b.audit
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c
        where id not in (current_setting('stc.test_collection_id')::uuid,'86000000-0000-4000-8000-000000000003'::uuid)) is distinct from b.other_collections then
    raise exception 'FAIL: collection editorial workflow altered existing member history, activities, other collections or audit';
  end if;
end;
$test$;
select 'PASS: separate collection verification and publication, stale checklist guards, privacy and achievement compatibility' as result;
