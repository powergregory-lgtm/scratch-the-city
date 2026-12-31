-- Disposable synthetic fixture only. Exercise baseline, privacy, first
-- publication, compatibility and simulated future revisions in a rollback.
begin;
do $fixture$
declare v_id uuid;
begin
  select id into strict v_id from public.catalogue_collections
    where title='Fixture revised collection' and publication_status='published' and verification_status='verified';
  if (select activity_ids from public.catalogue_collection_revisions where collection_id=v_id and revision_number=1)
    is distinct from array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid] then
    raise exception 'FAIL: baseline ordered checklist mismatch';
  end if;
  perform set_config('stc.revision_collection_id',v_id::text,false);
  if exists(select 1 from public.catalogue_collections c left join public.catalogue_collection_revisions r
      on r.collection_id=c.id and r.revision_number=1
      where (c.publication_status='draft' and r.collection_id is not null)
        or (c.publication_status in ('published','archived') and
          (r.collection_id is null or r.source<>'baseline' or r.activity_ids is distinct from
          coalesce((select array_agg(l.activity_id order by l.position,l.activity_id)
            from public.catalogue_collection_activities l where l.collection_id=c.id),array[]::uuid[])))) then
    raise exception 'FAIL: incorrect baseline revision inventory';
  end if;
  if exists(select 1 from public.user_saved_collections s left join public.user_collection_revision_achievements a
      on a.user_id=s.user_id and a.collection_id=s.collection_id and a.revision_number=1
      where s.completed_at is not null and (a.user_id is null or a.evidence_status<>'legacy_count_only'
        or a.completed_activity_ids is not null or a.completed_at is distinct from s.completed_at
        or a.completed_item_count is distinct from s.completed_item_count))
    or (select count(*) from public.user_saved_collections where completed_at is not null)<>(select count(*) from public.user_collection_revision_achievements) then
    raise exception 'FAIL: legacy achievements must preserve dates/counts without invented item evidence';
  end if;
end;
$fixture$;

set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  begin
    perform 1 from public.catalogue_collection_revisions;
    raise exception using errcode='XX000',message='FAIL: anon revision read';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.user_collection_revision_achievements;
    raise exception using errcode='XX000',message='FAIL: anon achievement read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.confirm_collection_revision_completion('86000000-0000-4000-8000-000000000003',1);
    raise exception using errcode='XX000',message='FAIL: anon revision confirmation';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare
 v_id uuid:=current_setting('stc.revision_collection_id')::uuid;
 v_legacy uuid:='86000000-0000-4000-8000-000000000003';
 v_earned public.user_collection_revision_achievements%rowtype;
 v_result jsonb;
 v_point_count integer;
 v_deleted integer;
begin
  if exists(select 1 from public.catalogue_collection_revisions) then raise exception 'FAIL: ordinary member can read admin revision table'; end if;
  select * into strict v_earned from public.user_collection_revision_achievements
    where collection_id=v_legacy and revision_number=1;
  if v_earned.user_id is distinct from auth.uid() or v_earned.evidence_status<>'legacy_count_only' or v_earned.completed_activity_ids is not null then
    raise exception 'FAIL: own legacy achievement or evidence boundary';
  end if;
  v_result:=public.confirm_collection_revision_completion(v_legacy,1);
  if v_result->>'evidence_status' is distinct from 'legacy_count_only' or
    (v_result->>'completed_at')::timestamptz is distinct from v_earned.completed_at or
    (v_result->>'completed_item_count')::integer is distinct from v_earned.completed_item_count then
    raise exception 'FAIL: legacy completion changed';
  end if;
  insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
  begin
    perform public.confirm_collection_revision_completion(v_id,1);
    raise exception using errcode='XX000',message='FAIL: incomplete revision confirmed';
  exception when raise_exception then
    if sqlerrm<>'Complete every experience in this collection before confirming it.' then raise; end if;
  end;
  perform public.complete_experience('87000000-0000-4000-8000-000000000007');
  select count(*) into v_point_count from public.point_transactions where user_id=auth.uid();
  v_result:=public.confirm_collection_completion(v_id);
  select * into strict v_earned from public.user_collection_revision_achievements where collection_id=v_id and revision_number=1;
  if v_result is distinct from jsonb_build_object('success',true,'completed_at',v_earned.completed_at,'completed_item_count',2)
    or v_earned.evidence_status<>'recorded' or v_earned.completed_item_count<>2 or v_earned.completed_activity_ids is distinct from
      array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid] then
    raise exception 'FAIL: old RPC did not record exact first revision';
  end if;
  if public.confirm_collection_revision_completion(v_id,1) is distinct from
    (v_result||jsonb_build_object('revision_number',1,'evidence_status','recorded')) then raise exception 'FAIL: repeated version confirmation not idempotent'; end if;
  if (select count(*) from public.point_transactions where user_id=auth.uid())<>v_point_count then
    raise exception 'FAIL: revision confirmation unexpectedly awarded points';
  end if;
  begin
    update public.user_collection_revision_achievements set completed_item_count=99 where collection_id=v_id;
    raise exception using errcode='XX000',message='FAIL: member tampered with earned evidence';
  exception when insufficient_privilege then null; end;
  delete from public.user_saved_collections where user_id=auth.uid() and collection_id=v_id;
  get diagnostics v_deleted=row_count;
  if v_deleted<>0 then raise exception 'FAIL: earned save deleted by client'; end if;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
begin
  if exists(select 1 from public.user_collection_revision_achievements) then raise exception 'FAIL: another member sees private achievements'; end if;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare v_id uuid; v_snapshot jsonb; v_result jsonb;
begin
  if exists(select 1 from public.user_collection_revision_achievements where user_id<>auth.uid()) then
    raise exception 'FAIL: admin sees another member private achievement';
  end if;
  v_result:=public.save_catalogue_collection_draft(null,null,'Fixture versioned publication',null,null,
    array['87000000-0000-4000-8000-000000000002'::uuid]);
  v_id:=(v_result->'snapshot'->'collection'->>'id')::uuid;
  if exists(select 1 from public.catalogue_collection_revisions where collection_id=v_id) then raise exception 'FAIL: draft has a published revision'; end if;
  v_snapshot:=public.read_catalogue_collection_editorial_review(v_id);
  v_snapshot:=public.apply_catalogue_collection_editorial_action(v_id,'verify',v_snapshot)->'snapshot';
  perform public.apply_catalogue_collection_editorial_action(v_id,'publish',v_snapshot);
  if not exists(select 1 from public.catalogue_collection_revisions where collection_id=v_id and revision_number=1
    and source='initial_publication' and recorded_by=auth.uid() and activity_ids=array['87000000-0000-4000-8000-000000000002'::uuid]) then
    raise exception 'FAIL: first publication did not record ordered v1';
  end if;
  begin
    update public.catalogue_collection_revisions set reason='Tampered' where collection_id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct admin revision change';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;

-- Simulate the next phase ONLY as privileged disposable fixture writes.
-- No client checklist editor is introduced in the foundation migration.
insert into public.catalogue_collection_activities(collection_id,activity_id,position)
values(current_setting('stc.revision_collection_id')::uuid,'86000000-0000-4000-8000-000000000001',3);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
begin
  begin
    perform public.confirm_collection_revision_completion(current_setting('stc.revision_collection_id')::uuid,1);
    raise exception using errcode='XX000',message='FAIL: unrecorded checklist modification earned';
  exception when raise_exception then
    if sqlerrm<>'The collection checklist does not match its current published revision. Refresh and review.' then raise; end if;
  end;
end;
$test$;
reset role;
insert into public.catalogue_collection_revisions(collection_id,revision_number,activity_ids,source,reason)
select current_setting('stc.revision_collection_id')::uuid,2,array_agg(activity_id order by position,activity_id),'editorial','Synthetic next version for compatibility testing'
from public.catalogue_collection_activities where collection_id=current_setting('stc.revision_collection_id')::uuid;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
declare v_id uuid:=current_setting('stc.revision_collection_id')::uuid; v_deleted integer;
begin
  begin
    perform public.confirm_collection_completion(v_id);
    raise exception using errcode='XX000',message='FAIL: old client earned an unreviewed v2';
  exception when raise_exception then
    if sqlerrm<>'Refresh the app to review the current collection revision before confirming.' then raise; end if;
  end;
  begin
    perform public.confirm_collection_revision_completion(v_id,1);
    raise exception using errcode='XX000',message='FAIL: newly earned obsolete version';
  exception when raise_exception then
    if sqlerrm<>'The collection checklist changed. Refresh and review the current revision.' then raise; end if;
  end;
  begin
    perform public.confirm_collection_revision_completion(v_id,2);
    raise exception using errcode='XX000',message='FAIL: incomplete v2 earned';
  exception when raise_exception then
    if sqlerrm<>'Complete every experience in this collection before confirming it.' then raise; end if;
  end;
  -- An unearned member may still remove and re-save their collection.
  delete from public.user_saved_collections where user_id=auth.uid() and collection_id=v_id;
  get diagnostics v_deleted=row_count;
  if v_deleted<>1 then raise exception 'FAIL: unearned save cannot be removed'; end if;
  insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.revision_collection_id')::uuid;
 v_first jsonb; v_second jsonb; v_count integer;
begin
  v_first:=public.confirm_collection_completion(v_id);
  if v_first->>'completed_item_count' is distinct from '2' then raise exception 'FAIL: first legacy snapshot changed before second earning'; end if;
  select count(*) into v_count from public.point_transactions where user_id=auth.uid();
  v_second:=public.confirm_collection_revision_completion(v_id,2);
  if v_second->>'completed_item_count' is distinct from '3' or v_second->>'revision_number' is distinct from '2'
    or v_second->>'evidence_status' is distinct from 'recorded' or not exists(
      select 1 from public.user_collection_revision_achievements where collection_id=v_id and revision_number=2
        and completed_activity_ids=array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid,'86000000-0000-4000-8000-000000000001'::uuid]) then
    raise exception 'FAIL: v2 evidence not recorded';
  end if;
  if public.confirm_collection_completion(v_id) is distinct from v_first
    or public.confirm_collection_revision_completion(v_id,2) is distinct from v_second
    or (select count(*) from public.user_collection_revision_achievements where collection_id=v_id)<>2
    or (select count(*) from public.point_transactions where user_id=auth.uid())<>v_count then
    raise exception 'FAIL: later earning replaced first snapshot, duplicated, or awarded unrequested points';
  end if;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.manage_catalogue_collection(current_setting('stc.revision_collection_id')::uuid,'archive',
 public.read_catalogue_collection_management_review(current_setting('stc.revision_collection_id')::uuid),null,'Revision fixture archive')->>'success';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.revision_collection_id')::uuid;
begin
  if public.confirm_collection_revision_completion(v_id,1)->>'completed_item_count' is distinct from '2'
    or public.confirm_collection_revision_completion(v_id,2)->>'completed_item_count' is distinct from '3' then
    raise exception 'FAIL: archived collection loses recorded revisions';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
begin
  begin
    perform public.confirm_collection_revision_completion(current_setting('stc.revision_collection_id')::uuid,2);
    raise exception using errcode='XX000',message='FAIL: archived pending revision earned';
  exception when raise_exception then
    if sqlerrm<>'This collection is not currently available.' then raise; end if;
  end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare v_id uuid:=current_setting('stc.revision_collection_id')::uuid;
begin
  perform public.manage_catalogue_collection(v_id,'restore',public.read_catalogue_collection_management_review(v_id),null,'Revision fixture restore');
  if (select count(*) from public.catalogue_collection_revisions where collection_id=v_id)<>2 or not exists(
      select 1 from public.catalogue_collection_revisions where collection_id=v_id and revision_number=1
       and activity_ids=array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid]) then
    raise exception 'FAIL: restoration rewrote history or created additional revision';
  end if;
end;
$test$;
reset role;
rollback;
select 'PASS: immutable collection revisions, legacy and exact achievement evidence, optional later revision confirmation' as result;
