-- Disposable synthetic fixture only, after availability regression.
-- Freeze all existing records; the only allowed new rows are a private draft and its ordered links.
insert into public.catalogue_collections(id,title,publication_status,verification_status,verified_at,verified_by)
values('88000000-0000-4000-8000-000000000001','Fixture verified collection draft','draft','verified',now(),'00000000-0000-4000-8000-000000000001'),
      ('88000000-0000-4000-8000-000000000002','Fixture legacy saved collection draft','draft','unverified',null,null);
insert into public.user_saved_collections(user_id,collection_id)
values('00000000-0000-4000-8000-000000000002','88000000-0000-4000-8000-000000000002');
create temp table collection_draft_baseline as select
  public.fixture_published_edit_history()-'collection links' as histories,
  (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c) as collections,
  (select jsonb_agg(to_jsonb(l) order by l.collection_id,l.activity_id) from public.catalogue_collection_activities l) as links,
  (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a) as activities,
  (select jsonb_agg(to_jsonb(e) order by e.id) from public.catalogue_activity_edits e) as audit;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
begin
  begin
    perform public.save_catalogue_collection_draft(null,null,'Unauthorized',null,null,array[]::uuid[]);
    raise exception using errcode='XX000',message='FAIL: member created a collection';
  exception when insufficient_privilege then null; end;
  begin
    perform public.read_catalogue_collection_draft('87000000-0000-4000-8000-000000000004');
    raise exception using errcode='XX000',message='FAIL: member read a private draft';
  exception when insufficient_privilege then null; end;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
  v_a uuid:='86000000-0000-4000-8000-000000000001';
  v_b uuid:='87000000-0000-4000-8000-000000000002';
  v_c uuid:='87000000-0000-4000-8000-000000000007';
  v_pub uuid:='a137cf05-f6f1-4ff7-864b-71b042a5bac9';
  v_verified uuid:='88000000-0000-4000-8000-000000000001';
  v_saved uuid:='88000000-0000-4000-8000-000000000002';
  v_id uuid;
  v_snapshot jsonb;
  v_empty jsonb;
  v_result jsonb;
  v_updated jsonb;
  v_retained jsonb;
  v_attempt record;
begin
  -- Even admins must use the workflow, including for link removal/reordering.
  begin
    insert into public.catalogue_collections(title) values('Bypass');
    raise exception using errcode='XX000',message='FAIL: direct collection creation';
  exception when insufficient_privilege then null; end;
  begin
    update public.catalogue_collections set publication_status='archived' where id=v_pub;
    raise exception using errcode='XX000',message='FAIL: direct collection update';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.catalogue_collection_activities(collection_id,activity_id,position) values(v_pub,v_a,6);
    raise exception using errcode='XX000',message='FAIL: direct collection link insertion';
  exception when insufficient_privilege then null; end;
  begin
    update public.catalogue_collection_activities set position=99 where collection_id=v_pub;
    raise exception using errcode='XX000',message='FAIL: direct collection link reorder';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.catalogue_collection_activities where collection_id=v_pub;
    raise exception using errcode='XX000',message='FAIL: direct collection link deletion';
  exception when insufficient_privilege then null; end;

  for v_attempt in select * from (values
    ('   '::text,array[]::uuid[],'Enter a collection title of 1 to 160 characters.'),
    ('  FIVE  ICONIC LANDMARKS ',array[]::uuid[],'A collection already has this title. Use the existing collection instead.'),
    ('Fixture duplicate links',array[v_a,v_a],'Collection experiences must be unique, valid IDs.'),
    ('Fixture null link',array[v_a,null::uuid],'Collection experiences must be unique, valid IDs.'),
    ('Fixture unpublished link',array['87000000-0000-4000-8000-000000000003'::uuid],'Only existing published experiences can be added. Remove unavailable items before saving.'),
    ('Fixture archived link',array['87000000-0000-4000-8000-000000000008'::uuid],'Only existing published experiences can be added. Remove unavailable items before saving.'),
    ('Fixture missing link',array['88000000-0000-4000-8000-000000000099'::uuid],'Only existing published experiences can be added. Remove unavailable items before saving.')
  ) as x(title,links,expected_error) loop
    begin
      perform public.save_catalogue_collection_draft(null,null,v_attempt.title,null,null,v_attempt.links);
      raise exception using errcode='XX000',message='FAIL: invalid draft accepted';
    exception when raise_exception then
      if sqlerrm<>v_attempt.expected_error then raise; end if;
    end;
  end loop;
  -- Draft may be started without any items, then filled and reordered.
  v_result:=public.save_catalogue_collection_draft(null,null,'  Fixture   cross-city   collection  ',' Initial draft ','Adventure',array[]::uuid[]);
  v_empty:=v_result->'snapshot';
  v_id:=(v_empty->'collection'->>'id')::uuid;
  if v_result->>'success'<>'true' or v_id is null
    or v_empty->'collection'->>'title'<>'Fixture cross-city collection'
    or v_empty->'collection'->>'publication_status'<>'draft'
    or v_empty->'collection'->>'verification_status'<>'unverified'
    or v_empty->'collection'->>'created_by'<>auth.uid()::text
    or v_empty->'links'<>'[]'::jsonb then raise exception 'FAIL: empty draft creation or defaults'; end if;
  if public.read_catalogue_collection_draft(v_id) is distinct from v_empty then
    raise exception 'FAIL: read snapshot differs from new draft';
  end if;
  v_result:=public.save_catalogue_collection_draft(v_id,v_empty,'Fixture cross-city collection','Two cities','Adventure',array[v_a,v_b]);
  v_snapshot:=v_result->'snapshot';
  if v_snapshot->'links'->0->>'activity_id'<>v_a::text or v_snapshot->'links'->1->>'activity_id'<>v_b::text
    or v_snapshot->'links'->0->>'position'<>'1' or v_snapshot->'links'->1->>'position'<>'2'
    or v_snapshot->'collection'->>'description'<>'Two cities' then raise exception 'FAIL: ordered cross-city draft'; end if;
  v_retained:=v_snapshot->'links'->1->'added_at';
  -- One stale write, one invalid write, then a change removing A and moving B.
  begin
    perform public.save_catalogue_collection_draft(v_id,v_empty,'Stale',null,null,array[v_c]);
    raise exception using errcode='XX000',message='FAIL: stale draft overwritten';
  exception when raise_exception then
    if sqlerrm<>'This collection draft changed. Refresh and review it before saving.' then raise; end if;
  end;
  begin
    perform public.save_catalogue_collection_draft(v_id,v_snapshot,'Five Iconic Landmarks',null,null,array[v_b]);
    raise exception using errcode='XX000',message='FAIL: duplicate rename accepted';
  exception when raise_exception then
    if sqlerrm<>'A collection already has this title. Use the existing collection instead.' then raise; end if;
  end;
  if public.read_catalogue_collection_draft(v_id) is distinct from v_snapshot then
    raise exception 'FAIL: rejected edit modified draft';
  end if;
  v_updated:=public.save_catalogue_collection_draft(v_id,v_snapshot,'Fixture revised collection','Reordered','Culture',array[v_b,v_c])->'snapshot';
  if v_updated->'collection'->>'id'<>v_id::text
    or v_updated->'collection'->>'created_by'<>auth.uid()::text
    or v_updated->'collection'->>'publication_status'<>'draft'
    or v_updated->'collection'->>'verification_status'<>'unverified'
    or v_updated->'links'->0->>'activity_id'<>v_b::text
    or v_updated->'links'->0->'added_at' is distinct from v_retained
    or v_updated->'links'->1->>'activity_id'<>v_c::text
    or v_updated->'links'->0->>'position'<>'1' or v_updated->'links'->1->>'position'<>'2'
    or jsonb_array_length(v_updated->'links')<>2 then raise exception 'FAIL: edit/reorder/retained link metadata'; end if;

  for v_attempt in select * from (values(v_pub),(v_verified)) as x(id) loop
    begin
      perform public.save_catalogue_collection_draft(v_attempt.id,'{}','Unauthorized edit',null,null,array[v_b]);
      raise exception using errcode='XX000',message='FAIL: protected collection edited';
    exception when raise_exception then
      if sqlerrm<>'Only private, unverified collection drafts can be edited.' then raise; end if;
    end;
  end loop;
  begin
    perform public.save_catalogue_collection_draft(v_saved,public.read_catalogue_collection_draft(v_saved),'Unsafe legacy draft',null,null,array[v_b]);
    raise exception using errcode='XX000',message='FAIL: saved legacy draft edited';
  exception when raise_exception then
    if sqlerrm<>'This collection has member saves and requires a separate editorial review.' then raise; end if;
  end;
  perform set_config('stc.test_collection_id',v_id::text,false);
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.test_collection_id')::uuid;
begin
  if exists(select 1 from public.catalogue_collections where id=v_id)
    or exists(select 1 from public.catalogue_collection_activities where collection_id=v_id) then
    raise exception 'FAIL: member sees private draft or links';
  end if;
  begin
    insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
    raise exception using errcode='XX000',message='FAIL: member saved private draft';
  exception when insufficient_privilege then null; end;
  if not exists(select 1 from public.catalogue_collections where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9' and publication_status='published') then
    raise exception 'FAIL: published collection disappeared';
  end if;
  if (public.confirm_collection_completion('86000000-0000-4000-8000-000000000003')->>'success') is distinct from 'true' then
    raise exception 'FAIL: previously earned collection could not be confirmed after drafting upgrade';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
declare v_pub uuid:='86000000-0000-4000-8000-000000000003';
begin
  if exists(select 1 from public.user_saved_collections where user_id=auth.uid() and collection_id=v_pub) then raise exception 'FAIL: expected unsaved collection in fixture'; end if;
  insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_pub);
  if not exists(select 1 from public.user_saved_collections where user_id=auth.uid() and collection_id=v_pub and completed_at is null) then raise exception 'FAIL: existing member collection save workflow'; end if;
  delete from public.user_saved_collections where user_id=auth.uid() and collection_id=v_pub;
end;
$test$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
declare v_id uuid:=current_setting('stc.test_collection_id')::uuid;
begin
  if exists(select 1 from public.catalogue_collections where id=v_id)
    or exists(select 1 from public.catalogue_collection_activities where collection_id=v_id) then
    raise exception 'FAIL: anon sees private collection';
  end if;
  begin
    perform public.read_catalogue_collection_draft(v_id);
    raise exception using errcode='XX000',message='FAIL: anon read draft RPC';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_catalogue_collection_draft(null,null,'Anon',null,null,array[]::uuid[]);
    raise exception using errcode='XX000',message='FAIL: anon save draft RPC';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
do $test$
declare b collection_draft_baseline%rowtype;
 v_id uuid:=current_setting('stc.test_collection_id')::uuid;
begin
  select * into strict b from collection_draft_baseline;
  if (public.fixture_published_edit_history()-'collection links') is distinct from b.histories
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c where id<>v_id) is distinct from b.collections
    or (select jsonb_agg(to_jsonb(l) order by l.collection_id,l.activity_id) from public.catalogue_collection_activities l where collection_id<>v_id) is distinct from b.links
    or (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a) is distinct from b.activities
    or (select jsonb_agg(to_jsonb(e) order by e.id) from public.catalogue_activity_edits e) is distinct from b.audit then
    raise exception 'FAIL: draft workflow altered pre-existing collection or member history rows';
  end if;
end;
$test$;
select 'PASS: private collection drafting, ordered canonical links, authorization and retained member history' as result;
