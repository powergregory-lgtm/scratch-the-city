-- Disposable synthetic fixture only. All test writes are rolled back.
begin;
do $fixture$
declare v_id uuid;
begin
  select id into strict v_id from public.catalogue_collections
    where title='Fixture revised collection' and publication_status='published' and verification_status='verified';
  perform set_config('stc.member_read_collection_id',v_id::text,false);
  if not exists(select 1 from public.user_saved_collections where collection_id=v_id and user_id='00000000-0000-4000-8000-000000000004')
    or exists(select 1 from public.user_saved_collections where collection_id=v_id and user_id='00000000-0000-4000-8000-000000000002') then
    raise exception 'FAIL: expected only the pending synthetic member save';
  end if;
end;
$fixture$;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  begin
    perform public.read_member_collection_revisions(array[current_setting('stc.member_read_collection_id')::uuid]);
    raise exception using errcode='XX000',message='FAIL: anonymous revision RPC execution';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  begin
    perform public.read_member_collection_revisions(array[current_setting('stc.member_read_collection_id')::uuid]);
    raise exception using errcode='XX000',message='FAIL: missing identity allowed';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.member_read_collection_id')::uuid;
 v_row record;
begin
  if exists(select 1 from public.catalogue_collection_revisions) then raise exception 'FAIL: member sees private revision records'; end if;
  select * into strict v_row from public.read_member_collection_revisions(array[v_id,'88000000-0000-4000-8000-000000000001'::uuid,'50000000-0000-4000-8000-000000000002'::uuid]);
  if v_row.collection_id is distinct from v_id or v_row.revision_number is distinct from 1 or v_row.publication_status is distinct from 'published'
    or v_row.activity_ids is distinct from array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid]
    or (to_jsonb(v_row)-array['collection_id','revision_number','publication_status','activity_ids'])<>'{}'::jsonb then
    raise exception 'FAIL: current version public payload or visibility';
  end if;
  if exists(select 1 from public.read_member_collection_revisions(array[]::uuid[])) then raise exception 'FAIL: empty request returns rows'; end if;
  begin
    perform public.read_member_collection_revisions(array[v_id,v_id]);
    raise exception using errcode='XX000',message='FAIL: duplicate IDs accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide unique, valid collection IDs.' then raise; end if;
  end;
  begin
    perform public.read_member_collection_revisions(array[null::uuid]);
    raise exception using errcode='XX000',message='FAIL: null ID accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide unique, valid collection IDs.' then raise; end if;
  end;
  begin
    perform public.read_member_collection_revisions(array_fill(v_id,array[101]));
    raise exception using errcode='XX000',message='FAIL: oversized request accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide up to 100 collection IDs.' then raise; end if;
  end;
  begin
    perform public.read_member_collection_revisions(null);
    raise exception using errcode='XX000',message='FAIL: null array accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide up to 100 collection IDs.' then raise; end if;
  end;
end;
$test$;
reset role;

-- Simulate the future editorial transaction in the disposable owner fixture:
-- the read model must return the latest exact order, not v1 or audit metadata.
insert into public.catalogue_collection_activities(collection_id,activity_id,position)
values(current_setting('stc.member_read_collection_id')::uuid,'86000000-0000-4000-8000-000000000001',3);
insert into public.catalogue_collection_revisions(collection_id,revision_number,activity_ids,source,reason)
select current_setting('stc.member_read_collection_id')::uuid,2,array_agg(activity_id order by position,activity_id),'editorial','Private synthetic editorial reason'
from public.catalogue_collection_activities where collection_id=current_setting('stc.member_read_collection_id')::uuid;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
declare v_id uuid:=current_setting('stc.member_read_collection_id')::uuid; v_row record;
begin
  select * into strict v_row from public.read_member_collection_revisions(array[v_id]);
  if v_row.revision_number is distinct from 2 or v_row.publication_status is distinct from 'published'
    or v_row.activity_ids is distinct from array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid,'86000000-0000-4000-8000-000000000001'::uuid] then
    raise exception 'FAIL: saved collection does not follow latest revision';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare v_id uuid:=current_setting('stc.member_read_collection_id')::uuid;
begin
  if exists(select 1 from public.read_member_collection_revisions(array['88000000-0000-4000-8000-000000000001'::uuid])) then
    raise exception 'FAIL: admin member read path leaks private draft';
  end if;
  perform public.manage_catalogue_collection(v_id,'archive',public.read_catalogue_collection_management_review(v_id),null,'Read model archive test');
  if exists(select 1 from public.read_member_collection_revisions(array[v_id])) then
    raise exception 'FAIL: admin member read path leaks unsaved archived collection';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
declare v_id uuid:=current_setting('stc.member_read_collection_id')::uuid; v_row record;
begin
  select * into strict v_row from public.read_member_collection_revisions(array[v_id]);
  if v_row.revision_number is distinct from 2 or v_row.publication_status is distinct from 'archived' or v_row.activity_ids is not null then
    raise exception 'FAIL: archived save did not retain private revision metadata safely';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.member_read_collection_id')::uuid;
begin
  if exists(select 1 from public.read_member_collection_revisions(array[v_id])) then raise exception 'FAIL: another member sees archived save'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.manage_catalogue_collection(current_setting('stc.member_read_collection_id')::uuid,'restore',
  public.read_catalogue_collection_management_review(current_setting('stc.member_read_collection_id')::uuid),null,'Read model restore test')->>'success';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
begin
  if not exists(select 1 from public.read_member_collection_revisions(array[current_setting('stc.member_read_collection_id')::uuid])
    where revision_number=2 and publication_status='published' and cardinality(activity_ids)=3) then
    raise exception 'FAIL: restored version missing';
  end if;
end;
$test$;
reset role;
rollback;
select 'PASS: member current revision read model, latest ordered checklist and archived privacy' as result;
