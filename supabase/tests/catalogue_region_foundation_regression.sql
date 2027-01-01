-- Disposable database only; all fixture geography and actions roll back.
begin;
insert into public.catalogue_regions(id,country,name,region_kind) values
 ('84300000-0000-4000-8000-000000000001','Fixture Country','Fixture North','Province'),
 ('84300000-0000-4000-8000-000000000002','Fixture Country','Fixture South','Province'),
 ('84300000-0000-4000-8000-000000000003','France','Fixture North','Region');
update public.cities set region_id='84300000-0000-4000-8000-000000000001' where id='84000000-0000-4000-8000-000000000001';
update public.cities set region_id='84300000-0000-4000-8000-000000000002' where id='84000000-0000-4000-8000-000000000002';
do $test$
begin
  begin
    update public.cities set region_id='84300000-0000-4000-8000-000000000003' where id='84000000-0000-4000-8000-000000000001';
    raise exception using errcode='XX000',message='FAIL: cross-country mapping';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.catalogue_regions(country,name,region_kind) values('Fixture Country','fixture north','Province');
    raise exception using errcode='XX000',message='FAIL: duplicate region in country';
  exception when unique_violation then null; end;
end;
$test$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select public.grant_catalogue_admin_scope('00000000-0000-4000-8000-000000000004','region','84300000-0000-4000-8000-000000000001','Regional fixture');
select public.grant_catalogue_admin_scope('00000000-0000-4000-8000-000000000002','country',(select id from public.catalogue_countries where name='Fixture Country'),'Country fixture');
select public.grant_catalogue_admin_scope('00000000-0000-4000-8000-000000000002','region','84300000-0000-4000-8000-000000000001','Overlap fixture');
reset role;
-- Cities added after appointment automatically inherit the region grant.
insert into public.cities(id,name,country,region_id) values
 ('84310000-0000-4000-8000-000000000001','Future regional city','Fixture Country','84300000-0000-4000-8000-000000000001'),
 ('84310000-0000-4000-8000-000000000002','Unmapped regional city','Fixture Country',null);
insert into public.activities(id,city_id,title,publication_status,verification_status,is_official_city_list,verified_by,verified_at)
values
 ('84320000-0000-4000-8000-000000000001','84310000-0000-4000-8000-000000000001','Regional nomination fixture','published','verified',false,'00000000-0000-4000-8000-000000000001',now()),
 ('84320000-0000-4000-8000-000000000002','84000000-0000-4000-8000-000000000002','Outside region nomination fixture','published','verified',false,'00000000-0000-4000-8000-000000000001',now());
set role authenticated;
do $test$
declare
  a uuid:='00000000-0000-4000-8000-000000000001';
  m uuid:='00000000-0000-4000-8000-000000000003';
  ca uuid:='00000000-0000-4000-8000-000000000002';
  ra uuid:='00000000-0000-4000-8000-000000000004';
  north uuid:='84300000-0000-4000-8000-000000000001';
  x uuid:='84000000-0000-4000-8000-000000000001';
  y uuid:='84000000-0000-4000-8000-000000000002';
  future_city uuid:='84310000-0000-4000-8000-000000000001';
  unmapped uuid:='84310000-0000-4000-8000-000000000002';
  ax uuid:='84320000-0000-4000-8000-000000000001';
  ay uuid:='84320000-0000-4000-8000-000000000002';
  p uuid; grant_id uuid; city_grant uuid; d uuid;
  sx uuid; sy uuid; nx uuid; ny uuid; post_revoke uuid;
  tx timestamptz; ty timestamptz; ntx timestamptz;
  r jsonb; snap jsonb;
begin
  perform set_config('request.jwt.claim.sub',a::text,true);
  select id into strict p from public.cities where name='Paris' and country='France';
  select id into strict grant_id from public.catalogue_admin_scopes where user_id=ra and region_id=north and revoked_at is null;
  begin
    perform public.grant_catalogue_admin_scope(ra,'region',north,'Duplicate');
    raise exception using errcode='XX000',message='FAIL: duplicate region grant';
  exception when raise_exception then if sqlerrm<>'This member already has this active assignment.' then raise; end if; end;
  begin
    perform public.grant_catalogue_admin_scope(ra,'region',gen_random_uuid(),'Invalid');
    raise exception using errcode='XX000',message='FAIL: missing region grant';
  exception when raise_exception then if sqlerrm<>'The selected country, region or city is unavailable.' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',ra::text,true);
  if not public.has_catalogue_city_scope(x) or not public.has_catalogue_city_scope(future_city)
    or not public.lock_catalogue_city_scope(future_city)
    or public.has_catalogue_city_scope(y) or public.has_catalogue_city_scope(unmapped) or public.has_catalogue_city_scope(p)
    or public.lock_catalogue_city_scope(y) or public.is_catalogue_admin()
    or exists(select 1 from public.catalogue_admin_scopes)
  then raise exception 'FAIL: region-only authority or audit isolation'; end if;
  if (select count(*) from public.catalogue_regions where id=north)<>1 then raise exception 'FAIL: canonical region read'; end if;
  begin
    perform public.grant_catalogue_admin_scope(ra,'city',y,'Self appoint');
    raise exception using errcode='XX000',message='FAIL: region admin self appointment';
  exception when insufficient_privilege then null; end;
  begin
    update public.cities set region_id=north where id=y;
    raise exception using errcode='XX000',message='FAIL: region admin remaps cities';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.catalogue_regions(country,name,region_kind) values('Fixture Country','Unauthorized region','Province');
    raise exception using errcode='XX000',message='FAIL: region admin creates geography';
  exception when insufficient_privilege then null; end;
  insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
    values(future_city,'Regional private draft','draft','unverified',false) returning id into d;
  select to_jsonb(v)-array['id','created_at','verified_at','verified_by'] into snap from public.activities v where id=d;
  perform public.apply_catalogue_editorial_action(d,'verify',snap);
  begin
    insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
      values(y,'Unauthorized regional draft','draft','unverified',false);
    raise exception using errcode='XX000',message='FAIL: out of region draft';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',m::text,true);
  r:=public.save_catalogue_suggestion(future_city,'Regional suggestion',null,null);
  sx:=(r->'submission'->>'id')::uuid; tx:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(y,'Outside region suggestion',null,null);
  sy:=(r->'submission'->>'id')::uuid; ty:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_official_nomination(ax,'Regional nomination');
  nx:=(r->'nomination'->>'id')::uuid; ntx:=(r->'nomination'->>'updated_at')::timestamptz;
  r:=public.save_official_nomination(ay,'Outside nomination');
  ny:=(r->'nomination'->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',ra::text,true);
  if (select count(*) from public.notifications where catalogue_submission_id=sx and notification_type='catalogue_submission_received')<>1
    or (select count(*) from public.notifications where official_nomination_id=nx and notification_type='official_nomination_received')<>1
    or exists(select 1 from public.notifications where catalogue_submission_id=sy or official_nomination_id=ny)
    or exists(select 1 from public.catalogue_submissions where id=sy)
    or exists(select 1 from public.catalogue_official_nominations where id=ny)
  then raise exception 'FAIL: region queue or notice isolation'; end if;
  begin
    perform public.review_catalogue_submission(sy,ty,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: out of region review';
  exception when insufficient_privilege then null; end;
  perform public.review_catalogue_submission(sx,tx,'approve_draft');
  select to_jsonb(v)-array['id','created_at','verified_at','verified_by'] into snap from public.activities v where id=ax;
  perform public.review_official_nomination(nx,ntx,'accept','Regional decision',snap);
  if not exists(select 1 from public.activities where id=ax and is_official_city_list)
    or not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=nx and action='accept')
  then raise exception 'FAIL: regional official review'; end if;
  perform set_config('request.jwt.claim.sub',ca::text,true);
  if not public.has_catalogue_city_scope(x) or not public.has_catalogue_city_scope(y) or not public.has_catalogue_city_scope(unmapped)
    or public.has_catalogue_city_scope(p)
    or (select count(*) from public.notifications where catalogue_submission_id in(sx,sy) and notification_type='catalogue_submission_received')<>2
    or (select count(*) from public.notifications where official_nomination_id in(nx,ny) and notification_type='official_nomination_received')<>2
  then raise exception 'FAIL: country compatibility or region overlap'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if not public.has_catalogue_city_scope(p) or not public.has_catalogue_city_scope(unmapped) then raise exception 'FAIL: global authority'; end if;
  city_grant:=public.grant_catalogue_admin_scope(ra,'city',y,'Independent city grant');
  perform public.revoke_catalogue_admin_scope(grant_id,'Revoke region fixture');
  perform set_config('request.jwt.claim.sub',ra::text,true);
  if public.has_catalogue_city_scope(x) or public.has_catalogue_city_scope(future_city) or public.lock_catalogue_city_scope(future_city)
    or not public.has_catalogue_city_scope(y) or exists(select 1 from public.activities where id=d)
    or exists(select 1 from public.catalogue_submissions where id=sx)
    or exists(select 1 from public.catalogue_official_nomination_events where nomination_id=nx)
  then raise exception 'FAIL: revoked region access or independent city grant'; end if;
  perform set_config('request.jwt.claim.sub',m::text,true);
  r:=public.save_catalogue_suggestion(future_city,'Regional after revocation',null,null);
  post_revoke:=(r->'submission'->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',ra::text,true);
  if exists(select 1 from public.notifications where catalogue_submission_id=post_revoke)
    or not exists(select 1 from public.notifications where catalogue_submission_id=sx)
  then raise exception 'FAIL: revoked regional notice or history'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if not exists(select 1 from public.catalogue_admin_scopes where id=grant_id and region_id=north and revoked_at is not null and revoke_reason='Revoke region fixture')
  then raise exception 'FAIL: regional audit history'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: optional canonical regions, inherited editorial and review authority, notifications, cross-country isolation and revocation' as result;
