-- Disposable synthetic fixture only; all test writes roll back.
begin;
do $fixture$
declare v_id uuid;
begin
  select id into strict v_id from public.catalogue_collections
    where title='Fixture revised collection' and publication_status='published' and verification_status='verified';
  perform set_config('stc.edit_revision_id',v_id::text,true);
  if (select activity_ids from public.catalogue_collection_revisions where collection_id=v_id and revision_number=1)
    is distinct from array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid]
    or (select count(*) from public.catalogue_collection_revisions where collection_id=v_id)<>1
    or not exists(select 1 from public.user_saved_collections where collection_id=v_id and user_id='00000000-0000-4000-8000-000000000004' and completed_at is null) then
    raise exception 'FAIL: unexpected revision editor fixture';
  end if;
end;
$fixture$;

set role anon;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.read_catalogue_collection_revision_review(current_setting('stc.edit_revision_id')::uuid);
    raise exception using errcode='XX000',message='FAIL: anon editor read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.revise_published_catalogue_collection(current_setting('stc.edit_revision_id')::uuid,'{}',array[]::uuid[],'test');
    raise exception using errcode='XX000',message='FAIL: anon editor write';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.read_catalogue_collection_revision_review(current_setting('stc.edit_revision_id')::uuid);
    raise exception using errcode='XX000',message='FAIL: no-session editor read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.revise_published_catalogue_collection(current_setting('stc.edit_revision_id')::uuid,'{}',array[]::uuid[],'test');
    raise exception using errcode='XX000',message='FAIL: no-session editor write';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_id uuid:=current_setting('stc.edit_revision_id')::uuid;
begin
  begin
    perform public.read_catalogue_collection_revision_review(v_id);
    raise exception using errcode='XX000',message='FAIL: member editor read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.revise_published_catalogue_collection(v_id,'{}',array[]::uuid[],'test');
    raise exception using errcode='XX000',message='FAIL: member editor write';
  exception when insufficient_privilege then null; end;
  insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
  perform public.complete_experience('87000000-0000-4000-8000-000000000007');
  if public.confirm_collection_revision_completion(v_id,1)->>'completed_item_count' is distinct from '2' then
    raise exception 'FAIL: could not earn fixture v1';
  end if;
end;
$test$;
reset role;

-- Capture exact pre-edit history, including first earned and pending save.
create temporary table revision_editor_before as
select
  (select jsonb_agg(to_jsonb(r) order by r.revision_number) from public.catalogue_collection_revisions r where r.collection_id=v.id) as revisions,
  (select jsonb_agg(to_jsonb(s) order by s.user_id) from public.user_saved_collections s where s.collection_id=v.id) as saves,
  (select jsonb_agg(to_jsonb(a) order by a.user_id,a.revision_number) from public.user_collection_revision_achievements a where a.collection_id=v.id) as achievements,
  (select jsonb_agg(to_jsonb(l) order by l.activity_id) from public.catalogue_collection_activities l where l.collection_id=v.id) as links,
  (select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id)::text,'[]')) from public.activities a) as activities,
  (select md5(coalesce(jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text)::text,'[]')) from public.point_transactions p) as points,
  (select md5(coalesce(jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text)::text,'[]')) from public.completions c) as memories,
  (select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.catalogue_collection_edits e) as detail_audit
from (select current_setting('stc.edit_revision_id')::uuid id) v;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare
  v_id uuid:=current_setting('stc.edit_revision_id')::uuid;
  v_a uuid:='87000000-0000-4000-8000-000000000002';
  v_b uuid:='87000000-0000-4000-8000-000000000007';
  v_c uuid:='86000000-0000-4000-8000-000000000001';
  v_unknown uuid:='ffffffff-ffff-4fff-8fff-ffffffffffff';
  v_original jsonb;
  v_preview jsonb;
  v_result jsonb;
  v_bad uuid[];
  v_draft uuid;
  v_archived uuid;
begin
  v_original:=public.read_catalogue_collection_revision_review(v_id);
  v_preview:=public.read_catalogue_collection_revision_review(v_id,array[v_a,v_b,v_c]);
  if v_preview->'revision' is distinct from v_original->'revision'
    or v_preview->'proposed_activity_ids' is distinct from to_jsonb(array[v_a,v_b,v_c])
    or v_preview->'proposed_activities'->2->>'id' is distinct from v_c::text then
    raise exception 'FAIL: exact ordered candidate preview missing';
  end if;
  foreach v_bad slice 1 in array array[array[v_a,v_a],array[v_a,null::uuid]] loop
    begin
      perform public.revise_published_catalogue_collection(v_id,v_preview,v_bad,'Invalid IDs');
      raise exception using errcode='XX000',message='FAIL: invalid IDs accepted';
    exception when raise_exception then
      if sqlerrm<>'Collection experiences must be unique, valid IDs.' then raise; end if;
    end;
  end loop;
  begin
    perform public.revise_published_catalogue_collection(v_id,v_preview,array[]::uuid[],'Empty');
    raise exception using errcode='XX000',message='FAIL: empty checklist accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide an ordered list of 1 to 500 experiences.' then raise; end if;
  end;
  begin
    perform public.revise_published_catalogue_collection(v_id,v_preview,array_fill(v_a,array[501]),'Too big');
    raise exception using errcode='XX000',message='FAIL: oversized checklist accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide an ordered list of 1 to 500 experiences.' then raise; end if;
  end;
  begin
    perform public.read_catalogue_collection_revision_review(v_id,array[v_a,v_unknown]);
    raise exception using errcode='XX000',message='FAIL: missing experience accepted';
  exception when raise_exception then
    if sqlerrm<>'Only existing published experiences can be included.' then raise; end if;
  end;
  select id into v_draft from public.activities where publication_status='draft' limit 1;
  select id into v_archived from public.activities where publication_status='archived' limit 1;
  foreach v_bad slice 1 in array array[array[v_a,v_draft],array[v_a,v_archived]] loop
    if v_bad[2] is not null then
      begin
        perform public.read_catalogue_collection_revision_review(v_id,v_bad);
        raise exception using errcode='XX000',message='FAIL: unavailable experience accepted';
      exception when raise_exception then
        if sqlerrm<>'Only existing published experiences can be included.' then raise; end if;
      end;
    end if;
  end loop;
  begin
    perform public.revise_published_catalogue_collection(v_id,v_preview,array[v_a,v_b,v_c],'   ');
    raise exception using errcode='XX000',message='FAIL: blank reason accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide a collection change reason of 1 to 500 characters.' then raise; end if;
  end;
  begin
    perform public.revise_published_catalogue_collection(v_id,v_original,array[v_a,v_b],'No change');
    raise exception using errcode='XX000',message='FAIL: unchanged checklist created a revision';
  exception when raise_exception then
    if sqlerrm<>'No checklist changes to publish.' then raise; end if;
  end;
  begin
    perform public.revise_published_catalogue_collection(v_id,v_preview,array[v_b,v_a,v_c],'Changed order without re-review');
    raise exception using errcode='XX000',message='FAIL: unreviewed proposal accepted';
  exception when raise_exception then
    if sqlerrm<>'The collection or proposed experiences changed. Refresh and review before continuing.' then raise; end if;
  end;
  begin
    perform public.revise_published_catalogue_collection(v_id,
      jsonb_set(v_preview,'{proposed_activities,2,title}','"Stale title"'),array[v_a,v_b,v_c],'Stale canonical row');
    raise exception using errcode='XX000',message='FAIL: stale candidate details accepted';
  exception when raise_exception then
    if sqlerrm<>'The collection or proposed experiences changed. Refresh and review before continuing.' then raise; end if;
  end;
  begin
    update public.catalogue_collection_activities set position=99 where collection_id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct admin link mutation';
  exception when insufficient_privilege then null; end;
  begin
    update public.catalogue_collection_revisions set reason='tamper' where collection_id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct admin revision mutation';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.catalogue_collection_revisions where collection_id=v_id)<>1 then
    raise exception 'FAIL: rejected proposals changed revision history';
  end if;

  v_result:=public.revise_published_catalogue_collection(v_id,v_preview,array[v_a,v_b,v_c],'Add third landmark');
  if v_result->>'success' is distinct from 'true' or v_result->>'revision_number' is distinct from '2'
    or v_result->'snapshot'->'revision'->'activity_ids' is distinct from to_jsonb(array[v_a,v_b,v_c])
    or ((v_result->'snapshot'->'collection') - 'updated_at'::text) is distinct from ((v_original->'collection') - 'updated_at'::text)
    or not exists(select 1 from public.catalogue_collection_revisions where collection_id=v_id and revision_number=2
      and activity_ids=array[v_a,v_b,v_c] and recorded_by=auth.uid() and source='editorial' and reason='Add third landmark') then
    raise exception 'FAIL: audited published revision or metadata';
  end if;
  begin
    perform public.revise_published_catalogue_collection(v_id,v_preview,array[v_a,v_b,v_c],'Replay stale preview');
    raise exception using errcode='XX000',message='FAIL: stale revision preview accepted';
  exception when raise_exception then
    if sqlerrm<>'The collection or proposed experiences changed. Refresh and review before continuing.' then raise; end if;
  end;
end;
$test$;
reset role;

do $preserve$
declare v_id uuid:=current_setting('stc.edit_revision_id')::uuid;
 b record;
begin
  select * into strict b from revision_editor_before;
  if (select jsonb_agg(to_jsonb(r) order by r.revision_number) from public.catalogue_collection_revisions r where r.collection_id=v_id and r.revision_number=1) is distinct from b.revisions
    or (select jsonb_agg(to_jsonb(s) order by s.user_id) from public.user_saved_collections s where s.collection_id=v_id) is distinct from b.saves
    or (select jsonb_agg(to_jsonb(a) order by a.user_id,a.revision_number) from public.user_collection_revision_achievements a where a.collection_id=v_id) is distinct from b.achievements
    or (select jsonb_agg(to_jsonb(l) order by l.activity_id) from public.catalogue_collection_activities l where l.collection_id=v_id and l.position<=2) is distinct from b.links
    or (select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id)::text,'[]')) from public.activities a) is distinct from b.activities
    or (select md5(coalesce(jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text)::text,'[]')) from public.point_transactions p) is distinct from b.points
    or (select md5(coalesce(jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text)::text,'[]')) from public.completions c) is distinct from b.memories
    or (select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.catalogue_collection_edits e) is distinct from b.detail_audit then
    raise exception 'FAIL: revision changed protected earlier history, content or rewards';
  end if;
end;
$preserve$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
do $test$
declare v_id uuid:=current_setting('stc.edit_revision_id')::uuid;
begin
  if not exists(select 1 from public.read_member_collection_revisions(array[v_id]) where revision_number=2 and cardinality(activity_ids)=3) then
    raise exception 'FAIL: pending savers do not see current version';
  end if;
  begin
    perform public.confirm_collection_revision_completion(v_id,1);
    raise exception using errcode='XX000',message='FAIL: obsolete checklist earned';
  exception when raise_exception then
    if sqlerrm<>'The collection checklist changed. Refresh and review the current revision.' then raise; end if;
  end;
  begin
    perform public.confirm_collection_completion(v_id);
    raise exception using errcode='XX000',message='FAIL: old client earned unreviewed version';
  exception when raise_exception then
    if sqlerrm<>'Refresh the app to review the current collection revision before confirming.' then raise; end if;
  end;
  begin
    perform public.confirm_collection_revision_completion(v_id,2);
    raise exception using errcode='XX000',message='FAIL: incomplete checklist earned';
  exception when raise_exception then
    if sqlerrm<>'Complete every experience in this collection before confirming it.' then raise; end if;
  end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_id uuid:=current_setting('stc.edit_revision_id')::uuid;
 v_first jsonb; v_second jsonb;
begin
  v_first:=public.confirm_collection_revision_completion(v_id,1);
  if v_first->>'completed_item_count' is distinct from '2'
    or exists(select 1 from public.user_collection_revision_achievements where collection_id=v_id and revision_number=2) then
    raise exception 'FAIL: previous achievement lost or new version automatically awarded';
  end if;
  v_second:=public.confirm_collection_revision_completion(v_id,2);
  if v_second->>'completed_item_count' is distinct from '3'
    or public.confirm_collection_revision_completion(v_id,2) is distinct from v_second
    or public.confirm_collection_completion(v_id) is distinct from (v_first-array['revision_number','evidence_status']) then
    raise exception 'FAIL: new explicit achievement or preserved first achievement';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_id uuid:=current_setting('stc.edit_revision_id')::uuid;
 v_b uuid:='87000000-0000-4000-8000-000000000007';
 v_c uuid:='86000000-0000-4000-8000-000000000001';
 v_order uuid[]:=array[v_c,v_b];
 v_b_added timestamptz;
 v_result jsonb;
begin
  select added_at into strict v_b_added from public.catalogue_collection_activities where collection_id=v_id and activity_id=v_b;
  v_result:=public.revise_published_catalogue_collection(v_id,public.read_catalogue_collection_revision_review(v_id,v_order),v_order,'Remove one and reorder');
  if v_result->>'revision_number' is distinct from '3'
    or (select array_agg(activity_id order by position) from public.catalogue_collection_activities where collection_id=v_id) is distinct from v_order
    or (select added_at from public.catalogue_collection_activities where collection_id=v_id and activity_id=v_b) is distinct from v_b_added then
    raise exception 'FAIL: removal/reorder or retained link timestamp';
  end if;
  v_order:=array[v_b,v_c];
  v_result:=public.revise_published_catalogue_collection(v_id,public.read_catalogue_collection_revision_review(v_id,v_order),v_order,'Order only');
  if v_result->>'revision_number' is distinct from '4' then raise exception 'FAIL: order-only revision not recorded'; end if;
  perform public.manage_catalogue_collection(v_id,'archive',public.read_catalogue_collection_management_review(v_id),null,'Archive revised collection');
  begin
    perform public.read_catalogue_collection_revision_review(v_id,v_order);
    raise exception using errcode='XX000',message='FAIL: archived collection revision preview';
  exception when raise_exception then
    if sqlerrm<>'Only verified published collections can have their checklist revised.' then raise; end if;
  end;
  perform public.manage_catalogue_collection(v_id,'restore',public.read_catalogue_collection_management_review(v_id),null,'Restore revised collection');
  if (select count(*) from public.catalogue_collection_revisions where collection_id=v_id)<>4
    or (select activity_ids from public.catalogue_collection_revisions where collection_id=v_id and revision_number=4) is distinct from v_order then
    raise exception 'FAIL: restore changed latest revision history';
  end if;
end;
$test$;
reset role;

do $final$
declare v_id uuid:=current_setting('stc.edit_revision_id')::uuid;
 b record;
begin
  select * into strict b from revision_editor_before;
  if (select jsonb_agg(to_jsonb(r) order by r.revision_number) from public.catalogue_collection_revisions r where r.collection_id=v_id and r.revision_number=1) is distinct from b.revisions
    or (select jsonb_agg(to_jsonb(a) order by a.user_id,a.revision_number) from public.user_collection_revision_achievements a where a.collection_id=v_id and a.revision_number=1) is distinct from b.achievements
    or (select jsonb_agg(to_jsonb(s) order by s.user_id) from public.user_saved_collections s where s.collection_id=v_id) is distinct from b.saves
    or (select count(*) from public.user_collection_revision_achievements where collection_id=v_id)<>2
    or (select md5(coalesce(jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text)::text,'[]')) from public.point_transactions p) is distinct from b.points
    or (select md5(coalesce(jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text)::text,'[]')) from public.completions c) is distinct from b.memories
    or (select md5(coalesce(jsonb_agg(to_jsonb(a) order by a.id)::text,'[]')) from public.activities a) is distinct from b.activities then
    raise exception 'FAIL: later revisions or earning changed protected history';
  end if;
end;
$final$;
rollback;
select 'PASS: audited checklist revisions, stale proposal protection, retained member history and optional later achievement' as result;
