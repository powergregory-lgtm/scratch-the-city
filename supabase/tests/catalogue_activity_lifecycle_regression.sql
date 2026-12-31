-- Disposable synthetic fixture only, after published correction regression.
insert into public.cities(id,name,country) values('87000000-0000-4000-8000-000000000001','Fixture lifecycle city','Fixture Country');
insert into public.activities(id,city_id,title,publication_status,verification_status,is_official_city_list,verified_at,verified_by)
values('87000000-0000-4000-8000-000000000002','87000000-0000-4000-8000-000000000001','Fixture lifecycle experience','published','verified',true,now(),'00000000-0000-4000-8000-000000000001'),
 ('87000000-0000-4000-8000-000000000003','87000000-0000-4000-8000-000000000001','Fixture lifecycle draft','draft','unverified',false,null,null);
insert into public.catalogue_collections(id,title,publication_status)
values('87000000-0000-4000-8000-000000000004','Fixture lifecycle draft collection','draft');
insert into public.catalogue_collection_activities(collection_id,activity_id,position)
values('87000000-0000-4000-8000-000000000004','87000000-0000-4000-8000-000000000002',1);
insert into public.user_lists(id,user_id) values('87000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000004');
insert into public.list_activities(list_id,activity_id)
values('87000000-0000-4000-8000-000000000005','87000000-0000-4000-8000-000000000002');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select public.complete_experience('87000000-0000-4000-8000-000000000002');
update public.completions set story='Original lifecycle memory',rating=4,photo_path='lifecycle-photo.jpg'
where activity_id='87000000-0000-4000-8000-000000000002' and user_id=auth.uid();
select public.confirm_city_completion('87000000-0000-4000-8000-000000000001');
insert into public.community_posts(author_id,activity_id,city_id,title,body,visibility)
values(auth.uid(),'87000000-0000-4000-8000-000000000002','87000000-0000-4000-8000-000000000001','Historic lifecycle post','Original story','public');
insert into public.travel_plan_activities(plan_id,activity_id,added_by,position)
values('40000000-0000-4000-8000-000000000001','87000000-0000-4000-8000-000000000002',auth.uid(),71);
reset role;
create temp table lifecycle_baseline as select public.fixture_published_edit_history() as histories,
 (select to_jsonb(a) from public.activities a where id='87000000-0000-4000-8000-000000000002') as original,
 (select count(*) from public.catalogue_activity_edits) as audit_count,
 (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c) as collections;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
begin
  begin
    perform public.apply_catalogue_lifecycle_action('87000000-0000-4000-8000-000000000002','archive','{}','Unauthorized');
    raise exception using errcode='XX000',message='FAIL: member could archive';
  exception when insufficient_privilege then null; end;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
  v_id uuid:='87000000-0000-4000-8000-000000000002';
  v_expected jsonb:=public.fixture_editorial_expected(v_id);
  v_result jsonb;
  v_count integer;
begin
  update public.activities set publication_status='archived' where id=v_id;
  get diagnostics v_count=row_count;
  if v_count<>0 then raise exception 'FAIL: direct admin archive allowed'; end if;
  begin
    perform public.apply_catalogue_lifecycle_action(v_id,'archive','{}','Stale');
    raise exception using errcode='XX000',message='FAIL: stale archive accepted';
  exception when raise_exception then
    if sqlerrm<>'This experience has changed. Refresh and review it before continuing.' then raise; end if;
  end;
  begin
    perform public.apply_catalogue_lifecycle_action(v_id,'archive',v_expected,'');
    raise exception using errcode='XX000',message='FAIL: blank reason accepted';
  exception when raise_exception then
    if sqlerrm<>'Provide an availability change reason of 1 to 500 characters.' then raise; end if;
  end;
  begin
    perform public.apply_catalogue_lifecycle_action(v_id,'delete',v_expected,'Invalid action');
    raise exception using errcode='XX000',message='FAIL: unknown action accepted';
  exception when raise_exception then
    if sqlerrm<>'Unknown catalogue lifecycle action.' then raise; end if;
  end;
  begin
    perform public.apply_catalogue_lifecycle_action('87000000-0000-4000-8000-000000000003','archive',public.fixture_editorial_expected('87000000-0000-4000-8000-000000000003'),'Draft');
    raise exception using errcode='XX000',message='FAIL: draft archived';
  exception when raise_exception then
    if sqlerrm<>'Only published experiences can be archived here.' then raise; end if;
  end;
  begin
    perform public.apply_catalogue_lifecycle_action('86000000-0000-4000-8000-000000000001','archive',public.fixture_editorial_expected('86000000-0000-4000-8000-000000000001'),'Would shrink earned collection');
    raise exception using errcode='XX000',message='FAIL: published collection silently shrank';
  exception when raise_exception then
    if sqlerrm<>'This experience belongs to a published collection. Update that collection deliberately before archiving.' then raise; end if;
  end;
  v_result:=public.apply_catalogue_lifecycle_action(v_id,'archive',v_expected,'Temporarily unavailable');
  if v_result->>'success'<>'true' or v_result->'activity'->>'publication_status'<>'archived'
    or (v_result->'activity'->>'is_official_city_list')::boolean is distinct from true
    or not exists(select 1 from public.catalogue_activity_edits where id=(v_result->>'edit_id')::uuid
      and edited_by=auth.uid() and before_content->>'publication_status'='published' and after_content=v_result->'activity') then
    raise exception 'FAIL: archive identity/official selection/audit';
  end if;
  begin
    perform public.apply_catalogue_lifecycle_action(v_id,'archive',public.fixture_editorial_expected(v_id),'Repeat');
    raise exception using errcode='XX000',message='FAIL: repeated archive succeeded';
  exception when raise_exception then
    if sqlerrm<>'Only published experiences can be archived here.' then raise; end if;
  end;
  begin
    insert into public.catalogue_collection_activities(collection_id,activity_id,position)
      values('86000000-0000-4000-8000-000000000003',v_id,2);
    raise exception using errcode='XX000',message='FAIL: archived item linked to a published collection';
  exception when check_violation then
    if sqlerrm<>'A published collection can only link published experiences.' then raise; end if;
  end;
  begin
    update public.catalogue_collections set publication_status='published' where id='87000000-0000-4000-8000-000000000004';
    raise exception using errcode='XX000',message='FAIL: collection with archived member published';
  exception when check_violation then
    if sqlerrm<>'Resolve unavailable experiences before publishing this collection.' then raise; end if;
  end;
end;
$test$;
reset role;

-- Existing authorized histories remain readable; new activity references are forbidden.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid:='87000000-0000-4000-8000-000000000002';
begin
  if not exists(select 1 from public.activities where id=v_id and publication_status='archived')
    or not exists(select 1 from public.completions where activity_id=v_id and user_id=auth.uid() and story='Original lifecycle memory' and rating=4 and photo_path='lifecycle-photo.jpg')
    or not exists(select 1 from public.travel_plan_activities where activity_id=v_id)
    or not exists(select 1 from public.community_posts where activity_id=v_id)
    or not exists(select 1 from public.user_city_completions where city_id='87000000-0000-4000-8000-000000000001' and user_id=auth.uid())
    or exists(select 1 from public.activities where id=v_id and publication_status='published')
    then raise exception 'FAIL: archived activity history or city discovery'; end if;
  if public.confirm_city_completion('87000000-0000-4000-8000-000000000001')->>'completed_item_count'<>'1' then
    raise exception 'FAIL: earned city snapshot lost';
  end if;
  begin
    perform public.return_experience_to_list(v_id);
    raise exception using errcode='XX000',message='FAIL: archived Memory returned to an unavailable list';
  exception when check_violation then null; end;
  begin
    insert into public.travel_plan_activities(plan_id,activity_id,added_by,position)
      values('40000000-0000-4000-8000-000000000001',v_id,auth.uid(),72);
    raise exception using errcode='XX000',message='FAIL: archived experience added to plan';
  exception when check_violation then null; end;
  begin
    insert into public.community_posts(author_id,activity_id,city_id,visibility) values(auth.uid(),v_id,'87000000-0000-4000-8000-000000000001','public');
    raise exception using errcode='XX000',message='FAIL: archived experience newly linked to post';
  exception when check_violation then null; end;
  if exists(select 1 from public.catalogue_activity_edits) then raise exception 'FAIL: member read audit'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
do $test$
declare v_id uuid:='87000000-0000-4000-8000-000000000002';
begin
  if not exists(select 1 from public.activities where id=v_id and publication_status='archived')
    or not exists(select 1 from public.list_activities where activity_id=v_id) then raise exception 'FAIL: saved archive disappeared'; end if;
  begin
    perform public.complete_experience(v_id);
    raise exception using errcode='XX000',message='FAIL: new archived completion';
  exception when check_violation then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
do $test$
begin
  if exists(select 1 from public.activities where id='87000000-0000-4000-8000-000000000002') then
    raise exception 'FAIL: unrelated member discovered archive';
  end if;
end;
$test$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  if exists(select 1 from public.activities where id='87000000-0000-4000-8000-000000000002') then raise exception 'FAIL: anonymous archive discovery'; end if;
  begin
    perform public.apply_catalogue_lifecycle_action(null,'restore','{}','Anonymous');
    raise exception using errcode='XX000',message='FAIL: anonymous restore';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;

do $test$
declare b lifecycle_baseline%rowtype;
begin
  select * into strict b from lifecycle_baseline;
  if public.fixture_published_edit_history() is distinct from b.histories
    or (select to_jsonb(a)-'publication_status' from public.activities a where id='87000000-0000-4000-8000-000000000002') is distinct from b.original-'publication_status'
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c) is distinct from b.collections
    or (select count(*) from public.catalogue_activity_edits)<>b.audit_count+1 then
    raise exception 'FAIL: archive altered histories/collection/identity or extra audit';
  end if;
end;
$test$;

-- A competing published normalized title prevents restoration until resolved.
insert into public.activities(id,city_id,title,publication_status)
values('87000000-0000-4000-8000-000000000006','87000000-0000-4000-8000-000000000001','  ＦＩＸＴＵＲＥ  lifecycle experience  ','published');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
 v_id uuid:='87000000-0000-4000-8000-000000000002';
 v_dup uuid:='87000000-0000-4000-8000-000000000006';
 v_expected jsonb:=public.fixture_editorial_expected(v_id);
 v_result jsonb;
begin
  begin
    perform public.apply_catalogue_lifecycle_action(v_id,'restore',v_expected,'Reopen');
    raise exception using errcode='XX000',message='FAIL: duplicate restored';
  exception when raise_exception then
    if sqlerrm<>'A published experience already has this title in the same city. Review the duplicate before restoring.' then raise; end if;
  end;
  perform public.apply_catalogue_lifecycle_action(v_dup,'archive',public.fixture_editorial_expected(v_dup),'Resolve duplicate');
  v_result:=public.apply_catalogue_lifecycle_action(v_id,'restore',v_expected,'Reopened');
  if v_result->>'success'<>'true' or v_result->'activity'->>'id'<>v_id::text
     or v_result->'activity'->>'publication_status'<>'published'
     or (v_result->'activity'->>'is_official_city_list')::boolean is distinct from true
     or not exists(select 1 from public.catalogue_activity_edits where id=(v_result->>'edit_id')::uuid
       and before_content->>'publication_status'='archived' and after_content=v_result->'activity') then
      raise exception 'FAIL: restore did not preserve identity and selection';
  end if;
end;
$test$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  if not exists(select 1 from public.activities where id='87000000-0000-4000-8000-000000000002' and publication_status='published')
    then raise exception 'FAIL: restored activity missing from public discovery'; end if;
end;
$test$;
reset role;

do $test$
declare b lifecycle_baseline%rowtype;
begin
  select * into strict b from lifecycle_baseline;
  if public.fixture_published_edit_history() is distinct from b.histories
    or (select to_jsonb(a) from public.activities a where id='87000000-0000-4000-8000-000000000002') is distinct from b.original
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.catalogue_collections c) is distinct from b.collections
    or (select count(*) from public.catalogue_activity_edits)<>b.audit_count+3
    or has_function_privilege('anon','public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text)','EXECUTE') then
      raise exception 'FAIL: restore changed histories or metadata; wrong audit or grants';
  end if;
end;
$test$;
-- Legacy published/unverified activity is still a valid reversible availability transition.
insert into public.activities(id,city_id,title,publication_status,verification_status,is_official_city_list)
values('87000000-0000-4000-8000-000000000007','87000000-0000-4000-8000-000000000001','Fixture legacy lifecycle','published','unverified',true),
 ('87000000-0000-4000-8000-000000000008','87000000-0000-4000-8000-000000000001','Fixture rejected lifecycle','archived','rejected',false);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare v_id uuid:='87000000-0000-4000-8000-000000000007';
 v_rejected uuid:='87000000-0000-4000-8000-000000000008';
begin
  perform public.apply_catalogue_lifecycle_action(v_id,'archive',public.fixture_editorial_expected(v_id),'Legacy closure');
  perform public.apply_catalogue_lifecycle_action(v_id,'restore',public.fixture_editorial_expected(v_id),'Legacy reopening');
  if not exists(select 1 from public.activities where id=v_id and publication_status='published'
    and verification_status='unverified' and verified_at is null and verified_by is null and is_official_city_list)
    then raise exception 'FAIL: legacy restore implicitly verified or changed selection'; end if;
  begin
    perform public.apply_catalogue_lifecycle_action(v_rejected,'restore',public.fixture_editorial_expected(v_rejected),'Rejected restoration');
    raise exception using errcode='XX000',message='FAIL: rejected experience restored';
  exception when raise_exception then
    if sqlerrm<>'This experience requires a separate verification review before restoration.' then raise; end if;
  end;
end;
$test$;
reset role;
select 'PASS: safe archive and restore, collection guards, history retention and permissions' as result;
