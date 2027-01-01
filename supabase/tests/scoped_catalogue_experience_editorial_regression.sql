-- Disposable database only. All test changes roll back.
begin;
set role authenticated;
do $test$
declare
  admin_id uuid:='00000000-0000-4000-8000-000000000001';
  member_id uuid:='00000000-0000-4000-8000-000000000002';
  city_admin uuid:='00000000-0000-4000-8000-000000000004';
  x uuid:='84000000-0000-4000-8000-000000000001';
  y uuid:='84000000-0000-4000-8000-000000000002';
  p uuid;
  country_id_value uuid;
  g uuid; h uuid; d uuid; e uuid; f uuid;
  snapshot jsonb; stale jsonb; changes jsonb;
  n integer;
begin
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  select id into strict p from public.cities where name='Paris' and country='France';
  select id into strict country_id_value from public.catalogue_countries where name='Fixture Country';
  insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
    values(y,'Scoped private neighbor draft','draft','unverified',false) returning id into e;
  insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
    values(p,'Scoped private foreign draft','draft','unverified',false) returning id into f;
  g:=public.grant_catalogue_admin_scope(member_id,'country',country_id_value,'Country editorial fixture');
  h:=public.grant_catalogue_admin_scope(city_admin,'city',x,'City editorial fixture');
  perform set_config('request.jwt.claim.sub',city_admin::text,true);
  if public.is_catalogue_admin() or exists(select 1 from public.activities where id in(e,f))
  then raise exception 'FAIL: city administrator reads foreign private drafts'; end if;
  insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
    values(x,'Scoped original experience','draft','unverified',false) returning id into d;
  update public.activities set description='Draft edit' where id=d;
  get diagnostics n=row_count;
  if n<>1 then raise exception 'FAIL: city admin draft edit'; end if;
  begin
    insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
      values(y,'Unauthorized draft','draft','unverified',false);
    raise exception using errcode='XX000',message='FAIL: out of city insert';
  exception when insufficient_privilege then null; end;
  begin
    update public.activities set publication_status='published' where id=d;
    raise exception using errcode='XX000',message='FAIL: direct publish';
  exception when insufficient_privilege then null; end;
  begin
    update public.activities set city_id=y where id=d;
    raise exception using errcode='XX000',message='FAIL: city transfer';
  exception when insufficient_privilege then null; end;
  begin
    update public.activities set id=gen_random_uuid() where id=d;
    raise exception using errcode='XX000',message='FAIL: identity replacement';
  exception when insufficient_privilege then null; end;
  update public.activities set title='Unauthorized edit' where id=e;
  get diagnostics n=row_count;
  if n<>0 then raise exception 'FAIL: foreign draft edited'; end if;
  select to_jsonb(a)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities a where id=d;
  stale:=snapshot;
  begin
    perform public.apply_catalogue_editorial_action(e,'verify',snapshot);
    raise exception using errcode='XX000',message='FAIL: foreign verification';
  exception when insufficient_privilege then null; end;
  perform public.apply_catalogue_editorial_action(d,'verify',snapshot);
  select to_jsonb(a)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities a where id=d;
  begin
    perform public.apply_catalogue_editorial_action(d,'publish',stale);
    raise exception using errcode='XX000',message='FAIL: stale review accepted';
  exception when raise_exception then if sqlerrm<>'This experience has changed. Refresh and review it before continuing.' then raise; end if; end;
  perform public.apply_catalogue_editorial_action(d,'publish',snapshot);
  select to_jsonb(a)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities a where id=d;
  perform public.apply_catalogue_editorial_action(d,'add_official',snapshot);
  select to_jsonb(a)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities a where id=d;
  changes:=jsonb_build_object('title','Scoped corrected experience','description','Corrected notes','category',null,'address',null,'website_url',null,'estimated_minutes',null);
  perform public.edit_published_catalogue_activity(d,snapshot,changes,'Correction fixture');
  if not exists(select 1 from public.catalogue_activity_edits where activity_id=d and edited_by=city_admin) then
    raise exception 'FAIL: scoped correction audit unavailable'; end if;
  select to_jsonb(a)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities a where id=d;
  perform public.apply_catalogue_lifecycle_action(d,'archive',snapshot,'Archive fixture');
  select to_jsonb(a)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities a where id=d;
  perform public.apply_catalogue_lifecycle_action(d,'restore',snapshot,'Restore fixture');
  if not exists(select 1 from public.activities where id=d and publication_status='published' and is_official_city_list and verified_by=city_admin)
    or (select count(*) from public.catalogue_activity_edits where activity_id=d)<>3
  then raise exception 'FAIL: scoped lifecycle or audit'; end if;
  begin
    perform public.read_catalogue_collection_draft(null);
    raise exception using errcode='XX000',message='FAIL: global collection access';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_official_nomination(null,null,'decline','Unauthorized');
    raise exception using errcode='XX000',message='FAIL: global nomination access';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  if not exists(select 1 from public.activities where id=e) or exists(select 1 from public.activities where id=f)
    or (select count(*) from public.catalogue_activity_edits where activity_id=d)<>3
  then raise exception 'FAIL: country scope or audit isolation'; end if;
  begin
    update public.activities set city_id=y where id=e and city_id=x; -- no matching row
    update public.activities set city_id=x where id=e; -- both cities in assigned country
    raise exception using errcode='XX000',message='FAIL: intra-country identity move';
  exception when insufficient_privilege then null; end;
  select to_jsonb(a)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities a where id=e;
  perform public.apply_catalogue_editorial_action(e,'verify',snapshot);
  begin
    perform public.edit_published_catalogue_activity(f,snapshot,changes,'Foreign correction');
    raise exception using errcode='XX000',message='FAIL: foreign correction';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_catalogue_lifecycle_action(f,'archive',snapshot,'Foreign archive');
    raise exception using errcode='XX000',message='FAIL: foreign lifecycle';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.revoke_catalogue_admin_scope(g,'End country fixture');
  perform public.revoke_catalogue_admin_scope(h,'End city fixture');
  if not exists(select 1 from public.activities where id=f) then raise exception 'FAIL: global admin lost access'; end if;
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  if exists(select 1 from public.activities where id=e) or exists(select 1 from public.catalogue_activity_edits where activity_id=d)
    or not exists(select 1 from public.activities where id=d)
  then raise exception 'FAIL: revocation or public read'; end if;
  begin
    perform public.apply_catalogue_editorial_action(e,'publish',snapshot);
    raise exception using errcode='XX000',message='FAIL: revoked editor still authorized';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
rollback;
select 'PASS: scoped experience editorial access, territory isolation, audit, revocation and global safeguards' as result;
