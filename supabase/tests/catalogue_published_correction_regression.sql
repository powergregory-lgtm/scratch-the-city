-- Disposable catalogue fixture only. Never execute on the main project.
-- A published experience with real references in all major user workflows.
alter table public.completions add column if not exists rating integer;
alter table public.completions add column if not exists photo_path text;
insert into public.activities(id,city_id,title,description,category,estimated_minutes,address,website_url,image_url,
  publication_status,verification_status,is_official_city_list,verified_at,verified_by)
values
 ('86000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Fixture published correction','Original description','Culture',60,'Original address','https://example.org/old','https://example.org/photo.jpg','published','verified',true,now(),'00000000-0000-4000-8000-000000000001'),
 ('86000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Fixture duplicate correction',null,null,null,null,null,null,'published','unverified',false,null,null);
insert into public.catalogue_collections(id,title,publication_status,verification_status)
values('86000000-0000-4000-8000-000000000003','Fixture correction collection','published','unverified');
insert into public.catalogue_collection_activities(collection_id,activity_id,position)
values('86000000-0000-4000-8000-000000000003','86000000-0000-4000-8000-000000000001',1);

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select public.complete_experience('86000000-0000-4000-8000-000000000001');
update public.completions set rating=1,story='Private fixture memory',photo_path='fixture-photo.jpg'
where user_id=auth.uid() and activity_id='86000000-0000-4000-8000-000000000001';
insert into public.community_posts(author_id,activity_id,city_id,title,body,visibility)
values(auth.uid(),'86000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Original story title','Original story text','public');
insert into public.travel_plan_activities(plan_id,activity_id,added_by,position)
values('40000000-0000-4000-8000-000000000001','86000000-0000-4000-8000-000000000001',auth.uid(),70);
insert into public.user_saved_collections(user_id,collection_id)
values(auth.uid(),'86000000-0000-4000-8000-000000000003');
select public.confirm_collection_completion('86000000-0000-4000-8000-000000000003');
reset role;
insert into public.list_activities(list_id,activity_id)
values('30000000-0000-4000-8000-000000000001','86000000-0000-4000-8000-000000000001');

-- Owner-only test helper: compare entire rows, not only counts.
create function public.fixture_published_edit_history() returns jsonb
language sql stable set search_path='' as $snapshot$
select jsonb_build_object(
 'completions',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.completions x),
 'lists',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.list_activities x),
 'posts',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.community_posts x),
 'plans',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.travel_plan_activities x),
 'points',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.point_transactions x),
 'badges',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.user_badges x),
 'city achievements',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.user_city_completions x),
 'collection links',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.catalogue_collection_activities x),
 'collection achievements',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.user_saved_collections x),
 'submissions',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.catalogue_submissions x),
 'notifications',(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.notifications x)
);
$snapshot$;
revoke all on function public.fixture_published_edit_history() from public,anon,authenticated;
create temp table edit_baseline as select public.fixture_published_edit_history() as histories,
 (select to_jsonb(a) from public.activities a where id='86000000-0000-4000-8000-000000000001') as original,
 (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a where id<>'86000000-0000-4000-8000-000000000001') as other_activities;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
begin
  begin
    perform public.edit_published_catalogue_activity('86000000-0000-4000-8000-000000000001','{}','{}','Unauthorized');
    raise exception using errcode='XX000',message='FAIL: ordinary member edited a published activity';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from public.catalogue_activity_edits) then raise exception 'FAIL: member saw audit history'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
  v_id uuid:='86000000-0000-4000-8000-000000000001';
  v_snapshot jsonb:=public.fixture_editorial_expected(v_id);
  v_values jsonb:=jsonb_build_object('title','Corrected fixture experience','description','Accurate description',
    'category','Outdoors','address','Corrected address','website_url','https://example.org/new','estimated_minutes',90);
  v_result jsonb;
  v_attempt record;
  v_changed integer;
begin
  update public.activities set title='Direct edit' where id=v_id;
  get diagnostics v_changed=row_count;
  if v_changed<>0 then raise exception 'FAIL: direct client published edit allowed'; end if;

  for v_attempt in select * from (values
    (v_snapshot,v_values||'{"city_id":"10000000-0000-4000-8000-000000000001"}'::jsonb,'Invalid city','Only published experience details may be edited.'),
    (v_snapshot,v_values||'{"publication_status":"draft"}'::jsonb,'Invalid status','Only published experience details may be edited.'),
    (v_snapshot,v_values||'{"is_official_city_list":false}'::jsonb,'Invalid membership','Only published experience details may be edited.'),
    (v_snapshot,v_values-'title','Missing title','Only published experience details may be edited.'),
    (v_snapshot,v_values||'{"estimated_minutes":0}'::jsonb,'Bad duration','Duration must be between 1 and 10,080 minutes.'),
    (v_snapshot,v_values||'{"website_url":"javascript:alert(1)"}'::jsonb,'Bad website','Enter an HTTP or HTTPS website without embedded credentials.'),
    (v_snapshot,v_values||'{"title":"  ＦＩＸＴＵＲＥ  duplicate correction  "}'::jsonb,'Duplicate','A published experience already has this title in the same city.'),
    (v_snapshot,v_values,' ','Provide an edit reason of 1 to 500 characters.'),
    ('{}'::jsonb,v_values,'Stale','This experience has changed. Refresh and review it before continuing.'),
    (v_snapshot,v_snapshot-'city_id'-'image_url'-'publication_status'-'verification_status'-'is_official_city_list','No-op','No published experience details have changed.')
  ) as a(expected,details,reason,message)
  loop
    begin
      perform public.edit_published_catalogue_activity(v_id,v_attempt.expected,v_attempt.details,v_attempt.reason);
      raise exception using errcode='XX000',message='FAIL: unsafe edit accepted: '||v_attempt.reason;
    exception when raise_exception then
      if sqlerrm<>v_attempt.message then raise; end if;
    end;
  end loop;
  if public.fixture_editorial_expected(v_id) is distinct from v_snapshot or exists(select 1 from public.catalogue_activity_edits) then
    raise exception 'FAIL: rejected edit changed catalogue or audit';
  end if;
  begin
    perform public.edit_published_catalogue_activity('85000000-0000-4000-8000-000000000003','{}',v_values,'Draft target');
    raise exception using errcode='XX000',message='FAIL: draft edited by published RPC';
  exception when raise_exception then
    if sqlerrm<>'Only an existing published experience can be corrected here.' then raise; end if;
  end;
  begin
    perform public.edit_published_catalogue_activity('85000000-0000-4000-8000-000000000001','{}',v_values,'Archived target');
    raise exception using errcode='XX000',message='FAIL: archived edited by published RPC';
  exception when raise_exception then
    if sqlerrm<>'Only an existing published experience can be corrected here.' then raise; end if;
  end;

  v_result:=public.edit_published_catalogue_activity(v_id,v_snapshot,v_values,'Correct operating details; same experience');
  if v_result->>'success'<>'true' or v_result->'activity'->>'id'<>v_id::text
    or v_result->'activity'->>'title'<>'Corrected fixture experience'
    or not exists(select 1 from public.catalogue_activity_edits where id=(v_result->>'edit_id')::uuid
      and activity_id=v_id and edited_by=auth.uid() and after_content=v_result->'activity'
      and before_content->>'title'='Fixture published correction') then raise exception 'FAIL: edit or audit was not recorded'; end if;
  begin
    perform public.edit_published_catalogue_activity(v_id,v_snapshot,v_values,'Stale retry');
    raise exception using errcode='XX000',message='FAIL: stale retry accepted';
  exception when raise_exception then
    if sqlerrm<>'This experience has changed. Refresh and review it before continuing.' then raise; end if;
  end;
  begin
    update public.catalogue_activity_edits set reason='Forged';
    raise exception using errcode='XX000',message='FAIL: admin tampered with audit';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.catalogue_activity_edits)<>1 then raise exception 'FAIL: extra audit rows'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
begin
  if exists(select 1 from public.catalogue_activity_edits) then raise exception 'FAIL: member saw audit'; end if;
  if not exists(select 1 from public.activities where id='86000000-0000-4000-8000-000000000001' and title='Corrected fixture experience' and is_official_city_list)
    or not exists(select 1 from public.completions where user_id=auth.uid() and activity_id='86000000-0000-4000-8000-000000000001' and rating=1 and story='Private fixture memory' and photo_path='fixture-photo.jpg') then
    raise exception 'FAIL: member cannot see corrected activity or original memory';
  end if;
end;
$test$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  if not exists(select 1 from public.activities where id='86000000-0000-4000-8000-000000000001' and title='Corrected fixture experience') then raise exception 'FAIL: discovery lost corrected item'; end if;
  begin
    perform public.edit_published_catalogue_activity(null,'{}','{}','Anonymous');
    raise exception using errcode='XX000',message='FAIL: anonymous edit';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from public.catalogue_activity_edits;
    raise exception using errcode='XX000',message='FAIL: anonymous audit read';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;

do $test$
declare b edit_baseline%rowtype;
  v_fields text[]:=array['title','description','category','address','website_url','estimated_minutes'];
begin
  select * into strict b from edit_baseline;
  if public.fixture_published_edit_history() is distinct from b.histories
    or (select jsonb_agg(to_jsonb(a) order by a.id) from public.activities a where id<>'86000000-0000-4000-8000-000000000001') is distinct from b.other_activities
    or (select to_jsonb(a)-v_fields from public.activities a where id='86000000-0000-4000-8000-000000000001') is distinct from (b.original-v_fields)
    or (select before_content from public.catalogue_activity_edits) is distinct from b.original then
      raise exception 'FAIL: correction changed identity, verification, membership or history';
  end if;
  if has_table_privilege('authenticated','public.catalogue_activity_edits','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('authenticated','public.catalogue_activity_edits','INSERT,UPDATE')
    or not has_function_privilege('authenticated','public.edit_published_catalogue_activity(uuid,jsonb,jsonb,text)','EXECUTE') then
    raise exception 'FAIL: audit/RPC permissions';
  end if;
end;
$test$;
select 'PASS: published correction, audit, duplicate/stale guards and exact member history preservation' as result;
