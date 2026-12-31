-- Disposable synthetic fixture only, after collection editorial workflow.
-- The runner opens a fresh psql connection per file.
do $fixture$
declare v_id uuid;
begin
  if exists(select 1 from public.catalogue_collection_edits) then
    raise exception 'FAIL: new collection audit must start empty';
  end if;
  select id into strict v_id from public.catalogue_collections
    where title='Fixture revised collection' and publication_status='published' and verification_status='verified'
      and created_by='00000000-0000-4000-8000-000000000001';
  if (select array_agg(activity_id order by position,activity_id) from public.catalogue_collection_activities where collection_id=v_id)
    is distinct from array['87000000-0000-4000-8000-000000000002'::uuid,'87000000-0000-4000-8000-000000000007'::uuid] then
    raise exception 'FAIL: expected previous synthetic published collection';
  end if;
  perform set_config('stc.management_collection_id',v_id::text,false);
end;
$fixture$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
insert into public.user_saved_collections(user_id,collection_id)
values(auth.uid(),current_setting('stc.management_collection_id')::uuid);
reset role;
create temp table collection_management_baseline as select
  public.fixture_published_edit_history() as histories,
  (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a) as activities,
  (select jsonb_agg(to_jsonb(e) order by e.id) from public.catalogue_activity_edits e) as activity_audit,
  (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c
    where id not in(current_setting('stc.management_collection_id')::uuid,'86000000-0000-4000-8000-000000000003'::uuid,'a137cf05-f6f1-4ff7-864b-71b042a5bac9'::uuid)) as other_collections,
  (select to_jsonb(c) from public.catalogue_collections c where id='86000000-0000-4000-8000-000000000003') as earned_collection,
  (select to_jsonb(c) from public.catalogue_collections c where id=current_setting('stc.management_collection_id')::uuid) as pending_collection,
  (select to_jsonb(c) from public.catalogue_collections c where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9') as legacy_collection;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.management_collection_id')::uuid;
begin
  begin
    perform public.read_catalogue_collection_management_review(v_id);
    raise exception using errcode='XX000',message='FAIL: member reads management review';
  exception when insufficient_privilege then null; end;
  begin
    perform public.manage_catalogue_collection(v_id,'archive','{}',null,'Unauthorized');
    raise exception using errcode='XX000',message='FAIL: member archives collection';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
 v_id uuid:='86000000-0000-4000-8000-000000000003';
 v_before jsonb:=public.read_catalogue_collection_management_review(v_id);
 v_values jsonb:='{"title":"  Fixture corrected collection  ","description":"Updated public description","category":"Culture"}';
 v_result jsonb;
 v_after jsonb;
 v_attempt record;
 v_edit public.catalogue_collection_edits%rowtype;
begin
  begin
    update public.catalogue_collections set title='Bypass' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct admin correction';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.catalogue_collection_activities where collection_id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct admin link removal';
  exception when insufficient_privilege then null; end;
  for v_attempt in select * from (values
    ('edit_details'::text,v_before,v_values||'{"links":[]}'::jsonb,'Invalid','Only title, description and category may be corrected.'),
    ('edit_details',v_before,v_values-'title','Missing','Only title, description and category may be corrected.'),
    ('edit_details',v_before,v_values||'{"title":null}'::jsonb,'Null','Only title, description and category may be corrected.'),
    ('edit_details',v_before,v_values||'{"title":"   "}'::jsonb,'Empty','Use a title of 1 to 160 characters, description up to 4000 and category up to 80.'),
    ('edit_details',v_before,v_values||'{"title":"  ＦＩＶＥ   ICONIC LANDMARKS "}'::jsonb,'Duplicate','Resolve the missing or duplicate collection title before continuing.'),
    ('edit_details',v_before,jsonb_build_object('title',v_before->'collection'->'title','description',v_before->'collection'->'description','category',v_before->'collection'->'category'),'No change','No collection details have changed.'),
    ('archive',v_before,null::jsonb,E' \t\n ','Provide a collection change reason of 1 to 500 characters.'),
    ('archive',v_before,v_values,'Unexpected fields','Availability actions cannot change collection details.'),
    ('archive',jsonb_set(v_before,'{links,0,activity,title}',to_jsonb('Stale activity'::text)),null,'Stale','This collection or its experiences changed. Refresh and review before continuing.'),
    ('restore',v_before,null,'Wrong state','Only archived collections can be restored.')
    ) as x(action,expected,vals,reason,error) loop
    begin
      perform public.manage_catalogue_collection(v_id,v_attempt.action,v_attempt.expected,v_attempt.vals,v_attempt.reason);
      raise exception using errcode='XX000',message='FAIL: invalid management action accepted';
    exception when raise_exception then
      if sqlerrm<>v_attempt.error then raise; end if;
    end;
  end loop;
  v_result:=public.manage_catalogue_collection(v_id,'edit_details',v_before,v_values,'  Correct misleading description  ');
  v_after:=v_result->'snapshot';
  if v_result->>'success' is distinct from 'true' or v_after->'collection'->>'title' is distinct from 'Fixture corrected collection'
    or v_after->'collection'->>'description' is distinct from 'Updated public description'
    or v_after->'collection'->>'category' is distinct from 'Culture'
    or ((v_before->'collection')-array['title','description','category','updated_at']) is distinct from ((v_after->'collection')-array['title','description','category','updated_at'])
    or v_after->'links' is distinct from v_before->'links' then
    raise exception 'FAIL: correction changed protected details or links';
  end if;
  select * into strict v_edit from public.catalogue_collection_edits where id=(v_result->>'edit_id')::uuid;
  if v_edit.collection_id<>v_id or v_edit.edited_by is distinct from auth.uid() or v_edit.action<>'edit_details'
    or v_edit.reason<>'Correct misleading description' or v_edit.before_content is distinct from v_before->'collection'
    or v_edit.after_content is distinct from v_after->'collection'
    or v_edit.checklist is distinct from jsonb_build_array((v_before->'links'->0)-'activity') then
    raise exception 'FAIL: incorrect correction audit';
  end if;
  begin
    update public.catalogue_collection_edits set reason='Tampered' where id=v_edit.id;
    raise exception using errcode='XX000',message='FAIL: direct audit modification';
  exception when insufficient_privilege then null; end;
  begin
    perform public.manage_catalogue_collection(v_id,'archive',v_before,null,'Old snapshot');
    raise exception using errcode='XX000',message='FAIL: stale collection archive';
  exception when raise_exception then
    if sqlerrm<>'This collection or its experiences changed. Refresh and review before continuing.' then raise; end if;
  end;
  v_before:=v_after;
  v_after:=public.manage_catalogue_collection(v_id,'archive',v_before,null,'Retire earned collection temporarily')->'snapshot';
  if v_after->'collection'->>'publication_status' is distinct from 'archived'
    or ((v_after->'collection')-array['publication_status','updated_at']) is distinct from ((v_before->'collection')-array['publication_status','updated_at'])
    or v_after->'links' is distinct from v_before->'links' then
    raise exception 'FAIL: archive changed collection content or checklist';
  end if;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:='86000000-0000-4000-8000-000000000003'; v_save public.user_saved_collections%rowtype; v_result jsonb;
begin
  select * into strict v_save from public.user_saved_collections where user_id=auth.uid() and collection_id=v_id;
  if v_save.completed_at is null or v_save.completed_item_count is null
    or not exists(select 1 from public.catalogue_collections where id=v_id and publication_status='archived')
    or exists(select 1 from public.catalogue_collection_activities where collection_id=v_id) then
    raise exception 'FAIL: archived earned collection visibility or saved snapshot';
  end if;
  v_result:=public.confirm_collection_completion(v_id);
  if v_result->>'success' is distinct from 'true' or (v_result->>'completed_at')::timestamptz is distinct from v_save.completed_at
    or (v_result->>'completed_item_count')::integer is distinct from v_save.completed_item_count then
    raise exception 'FAIL: archived achievement changed';
  end if;
  if exists(select 1 from public.catalogue_collection_edits) then raise exception 'FAIL: member saw private audit'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
declare v_id uuid:='86000000-0000-4000-8000-000000000003';
begin
  if exists(select 1 from public.catalogue_collections where id=v_id) then
    raise exception 'FAIL: non-saving member can discover archived collection';
  end if;
  begin
    insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
    raise exception using errcode='XX000',message='FAIL: newly saved archived collection';
  exception when check_violation then
    if sqlerrm<>'Only published collections can be newly saved.' then raise; end if;
  end;
end;
$test$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
declare v_id uuid:='86000000-0000-4000-8000-000000000003';
begin
  if exists(select 1 from public.catalogue_collections where id=v_id) then raise exception 'FAIL: archived collection visible anonymously'; end if;
  begin
    perform public.read_catalogue_collection_management_review(v_id);
    raise exception using errcode='XX000',message='FAIL: anon management read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.manage_catalogue_collection(v_id,'restore','{}',null,'Unauthorized');
    raise exception using errcode='XX000',message='FAIL: anon restore';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.catalogue_collection_edits;
    raise exception using errcode='XX000',message='FAIL: anon audit read';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare v_earned uuid:='86000000-0000-4000-8000-000000000003';
 v_id uuid:=current_setting('stc.management_collection_id')::uuid;
 v_before jsonb; v_after jsonb;
begin
  v_before:=public.read_catalogue_collection_management_review(v_earned);
  v_after:=public.manage_catalogue_collection(v_earned,'restore',v_before,null,'Reopen earned collection')->'snapshot';
  if v_after->'collection'->>'publication_status' is distinct from 'published' or v_after->'links' is distinct from v_before->'links' then
    raise exception 'FAIL: earned collection did not restore with its exact checklist';
  end if;
  v_before:=public.read_catalogue_collection_management_review(v_id);
  v_after:=public.manage_catalogue_collection(v_id,'archive',v_before,null,'Temporary closure')->'snapshot';
  if v_after->'collection'->>'publication_status' is distinct from 'archived' or v_after->'links' is distinct from v_before->'links' then
    raise exception 'FAIL: pending collection did not archive with its exact checklist';
  end if;
  begin
    perform public.apply_catalogue_lifecycle_action('87000000-0000-4000-8000-000000000007','archive',
      public.fixture_editorial_expected('87000000-0000-4000-8000-000000000007'),'Temporary fixture closure');
    begin
      perform public.manage_catalogue_collection(v_id,'restore',public.read_catalogue_collection_management_review(v_id),null,'Unavailable link');
      raise exception using errcode='XX000',message='FAIL: restored collection with unavailable experience';
    exception when raise_exception then
      if sqlerrm<>'Every collection experience must be published before restoration.' then raise; end if;
    end;
    raise exception using errcode='Z0001',message='Rollback temporary experience archive';
  exception when sqlstate 'Z0001' then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
declare v_id uuid:=current_setting('stc.management_collection_id')::uuid;
begin
  if not exists(select 1 from public.user_saved_collections where user_id=auth.uid() and collection_id=v_id and completed_at is null)
    or not exists(select 1 from public.catalogue_collections where id=v_id and publication_status='archived') then
    raise exception 'FAIL: pending archived save disappeared';
  end if;
  begin
    perform public.confirm_collection_completion(v_id);
    raise exception using errcode='XX000',message='FAIL: pending archived collection confirmed';
  exception when raise_exception then
    if sqlerrm<>'This collection is not currently available.' then raise; end if;
  end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare v_id uuid:=current_setting('stc.management_collection_id')::uuid;
 v_legacy uuid:='a137cf05-f6f1-4ff7-864b-71b042a5bac9';
 v_before jsonb; v_after jsonb; v_archived jsonb;
begin
  v_before:=public.read_catalogue_collection_management_review(v_id);
  v_after:=public.manage_catalogue_collection(v_id,'restore',v_before,null,'Reopen pending collection')->'snapshot';
  if v_after->'collection'->>'publication_status' is distinct from 'published' or v_after->'links' is distinct from v_before->'links' then
    raise exception 'FAIL: pending collection did not restore with exact checklist';
  end if;
  v_before:=public.read_catalogue_collection_management_review(v_legacy);
  if v_before->'collection'->>'verification_status' is distinct from 'unverified' then raise exception 'FAIL: expected older unverified fixture'; end if;
  v_archived:=public.manage_catalogue_collection(v_legacy,'archive',v_before,null,'Legacy archival')->'snapshot';
  v_after:=public.manage_catalogue_collection(v_legacy,'restore',v_archived,null,'Legacy restoration')->'snapshot';
  if ((v_after->'collection')-'updated_at') is distinct from ((v_before->'collection')-'updated_at')
    or v_after->'links' is distinct from v_before->'links' then
    raise exception 'FAIL: legacy restore implicitly verified or changed collection';
  end if;
  if (select count(*) from public.catalogue_collection_edits)<>7
    or (select count(*) from public.catalogue_collection_edits where action='edit_details')<>1
    or (select count(*) from public.catalogue_collection_edits where action='archive')<>3
    or (select count(*) from public.catalogue_collection_edits where action='restore')<>3 then
    raise exception 'FAIL: each successful action must have exactly one audit';
  end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:=current_setting('stc.management_collection_id')::uuid;
begin
  if not exists(select 1 from public.catalogue_collections where id=v_id and publication_status='published')
    or (select count(*) from public.catalogue_collection_activities where collection_id=v_id)<>2 then
    raise exception 'FAIL: restored published collection not discoverable';
  end if;
  begin
    insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
    raise exception using errcode='Z0001',message='Rollback successful restored collection save';
  exception when sqlstate 'Z0001' then null; end;
end;
$test$;
reset role;

do $test$
declare b collection_management_baseline%rowtype;
begin
  select * into strict b from collection_management_baseline;
  if public.fixture_published_edit_history() is distinct from b.histories
    or (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a) is distinct from b.activities
    or (select jsonb_agg(to_jsonb(e) order by e.id) from public.catalogue_activity_edits e) is distinct from b.activity_audit
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c
      where id not in(current_setting('stc.management_collection_id')::uuid,'86000000-0000-4000-8000-000000000003'::uuid,'a137cf05-f6f1-4ff7-864b-71b042a5bac9'::uuid)) is distinct from b.other_collections
    or (select to_jsonb(c)-array['title','description','category','updated_at'] from public.catalogue_collections c where id='86000000-0000-4000-8000-000000000003')
      is distinct from (b.earned_collection-array['title','description','category','updated_at'])
    or (select to_jsonb(c)-'updated_at' from public.catalogue_collections c where id=current_setting('stc.management_collection_id')::uuid)
      is distinct from (b.pending_collection-'updated_at')
    or (select to_jsonb(c)-'updated_at' from public.catalogue_collections c where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9')
      is distinct from (b.legacy_collection-'updated_at') then
    raise exception 'FAIL: collection management modified protected member or catalogue history';
  end if;
end;
$test$;
select 'PASS: audited collection corrections, archive and restore, saved and earned history protection' as result;
