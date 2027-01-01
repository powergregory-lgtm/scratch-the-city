-- Disposable database only. All actions roll back.
begin;
do $test$
begin
  if exists(select 1 from public.catalogue_admin_scopes)
  or (select count(*) from public.catalogue_countries)<>(select count(distinct country) from public.cities)
  then raise exception 'FAIL: geographic foundation backfill'; end if;
end;
$test$;
insert into auth.users(id) values('99500000-0000-4000-8000-000000000001');
insert into public.profiles(id,is_public,username) values('99500000-0000-4000-8000-000000000001',false,'fixture-scope-account');
set role anon;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.has_catalogue_city_scope(null);
    raise exception using errcode='XX000',message='FAIL: anonymous scope helper';
  exception when insufficient_privilege then null; end;
  begin
    perform public.grant_catalogue_admin_scope(null,null,null,null);
    raise exception using errcode='XX000',message='FAIL: anonymous assignment';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.catalogue_admin_scopes;
    raise exception using errcode='XX000',message='FAIL: anonymous audit access';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
do $test$
declare
  a uuid:='00000000-0000-4000-8000-000000000001';
  m uuid:='00000000-0000-4000-8000-000000000002';
  o uuid:='00000000-0000-4000-8000-000000000004';
  x uuid:='84000000-0000-4000-8000-000000000001';
  y uuid:='84000000-0000-4000-8000-000000000002';
  k uuid; p uuid; g uuid; own_city uuid; second_city uuid; outsider_city uuid;
begin
  select id into strict k from public.catalogue_countries where name='Fixture Country';
  select id into strict p from public.cities where name='Paris' and country='France';
  perform set_config('request.jwt.claim.sub',m::text,true);
  if public.has_catalogue_city_scope(x) or public.has_catalogue_city_scope(null) or public.is_catalogue_admin()
  then raise exception 'FAIL: unassigned member scope'; end if;
  begin
    perform public.grant_catalogue_admin_scope(m,'country',k,'Self appoint');
    raise exception using errcode='XX000',message='FAIL: self appointment';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if not public.is_catalogue_admin() or not public.has_catalogue_city_scope(p) or public.has_catalogue_city_scope(null)
  then raise exception 'FAIL: global eligibility'; end if;
  g:=public.grant_catalogue_admin_scope(m,'country',k,'Country assignment');
  own_city:=public.grant_catalogue_admin_scope(m,'city',x,'Independent city assignment');
  second_city:=public.grant_catalogue_admin_scope(m,'city',p,'Additional city assignment');
  outsider_city:=public.grant_catalogue_admin_scope(o,'city',y,'City only');
  perform public.grant_catalogue_admin_scope('99500000-0000-4000-8000-000000000001','city',x,'Account deletion fixture');
  if (select count(*) from public.catalogue_admin_scopes where revoked_at is null and user_id is not null)<>5
    or not exists(select 1 from public.catalogue_admin_scopes where id=g and granted_by=a and subject_user_id=m and grant_reason='Country assignment')
  then raise exception 'FAIL: audited assignment history'; end if;
  begin
    perform public.grant_catalogue_admin_scope(m,'country',k,'Duplicate');
    raise exception using errcode='XX000',message='FAIL: duplicate country grant';
  exception when raise_exception then if sqlerrm<>'This member already has this active assignment.' then raise; end if; end;
  begin
    perform public.grant_catalogue_admin_scope(m,'city',x,'Duplicate');
    raise exception using errcode='XX000',message='FAIL: duplicate city grant';
  exception when raise_exception then if sqlerrm<>'This member already has this active assignment.' then raise; end if; end;
  begin
    perform public.grant_catalogue_admin_scope(m,'global',k,'Invalid role');
    raise exception using errcode='XX000',message='FAIL: global grant via scoped RPC';
  exception when raise_exception then if sqlerrm<>'Choose a country or city and record a reason (1–2000 characters).' then raise; end if; end;
  begin
    perform public.grant_catalogue_admin_scope(m,'city',gen_random_uuid(),'Missing city');
    raise exception using errcode='XX000',message='FAIL: unknown city granted';
  exception when raise_exception then if sqlerrm<>'The selected country or city is unavailable.' then raise; end if; end;
  begin
    perform public.grant_catalogue_admin_scope(a,'city',x,'Global member');
    raise exception using errcode='XX000',message='FAIL: assign global admin as scoped';
  exception when raise_exception then if sqlerrm<>'Choose a member who is not already a global administrator.' then raise; end if; end;
  begin
    perform public.grant_catalogue_admin_scope(m,'city',y,chr(9)||chr(10));
    raise exception using errcode='XX000',message='FAIL: blank grant reason';
  exception when raise_exception then if sqlerrm<>'Choose a country or city and record a reason (1–2000 characters).' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',m::text,true);
  if not public.has_catalogue_city_scope(x) or not public.has_catalogue_city_scope(y) or not public.has_catalogue_city_scope(p)
    or public.is_catalogue_admin() or exists(select 1 from public.catalogue_admins)
    or exists(select 1 from public.catalogue_admin_scopes)
    or public.has_catalogue_city_scope(gen_random_uuid())
  then raise exception 'FAIL: country, multi-city or private audit boundary'; end if;
  -- Assignments alone do not activate any legacy editorial authority.
  if exists(select 1 from public.activities where id='85000000-0000-4000-8000-000000000003')
  then raise exception 'FAIL: inactive scope exposed private draft'; end if;
  begin
    insert into public.activities(city_id,title) values(x,'Unauthorized draft');
    raise exception using errcode='XX000',message='FAIL: early scoped edit access';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_catalogue_editorial_action(null,'verify',null);
    raise exception using errcode='XX000',message='FAIL: early editorial RPC access';
  exception when insufficient_privilege then null; end;
  begin
    perform public.read_catalogue_collection_draft(null);
    raise exception using errcode='XX000',message='FAIL: global collection access';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_official_nomination(null,null,'decline','Unauthorized');
    raise exception using errcode='XX000',message='FAIL: early nomination review access';
  exception when insufficient_privilege then null; end;
  begin
    perform public.grant_catalogue_admin_scope(o,'city',x,'Delegate');
    raise exception using errcode='XX000',message='FAIL: country admin delegates';
  exception when insufficient_privilege then null; end;
  begin
    perform public.revoke_catalogue_admin_scope(g,'Self revoke');
    raise exception using errcode='XX000',message='FAIL: scoped member revokes assignment';
  exception when insufficient_privilege then null; end;
  begin
    update public.catalogue_admin_scopes set revoked_at=now() where id=g;
    raise exception using errcode='XX000',message='FAIL: direct scope update';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.catalogue_countries(name) values('Unapproved territory');
    raise exception using errcode='XX000',message='FAIL: direct country insertion';
  exception when insufficient_privilege then null; end;
  begin
    update public.cities set country='France' where id=x;
    raise exception using errcode='XX000',message='FAIL: geographic reassignment';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',o::text,true);
  if not public.has_catalogue_city_scope(y) or public.has_catalogue_city_scope(x) or public.has_catalogue_city_scope(p)
    or public.is_catalogue_admin() then raise exception 'FAIL: city scope escapes city'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.revoke_catalogue_admin_scope(outsider_city,'City assignment ended');
  perform set_config('request.jwt.claim.sub',o::text,true);
  if public.has_catalogue_city_scope(y) then raise exception 'FAIL: revoked city still authorized'; end if;
end;
$test$;
reset role;

-- A new canonical city in an assigned country inherits country eligibility.
insert into public.cities(id,name,country) values('99500000-0000-4000-8000-000000000002','New scope fixture city','Fixture Country');
do $test$
begin
  begin
    insert into public.cities(id,name,country) values(gen_random_uuid(),'Unregistered city','Unregistered fixture country');
    raise exception using errcode='XX000',message='FAIL: unregistered country allowed';
  exception when foreign_key_violation then null; end;
end;
$test$;
delete from public.profiles where id='99500000-0000-4000-8000-000000000001';
delete from auth.users where id='99500000-0000-4000-8000-000000000001';
do $test$
begin
  if not exists(select 1 from public.catalogue_admin_scopes where subject_user_id='99500000-0000-4000-8000-000000000001'
    and user_id is null and grant_reason='Account deletion fixture') then
    raise exception 'FAIL: account deletion retained authority or erased appointment audit'; end if;
end;
$test$;
set role authenticated;
do $test$
declare
  a uuid:='00000000-0000-4000-8000-000000000001';
  m uuid:='00000000-0000-4000-8000-000000000002';
  x uuid:='84000000-0000-4000-8000-000000000001';
  y uuid:='84000000-0000-4000-8000-000000000002';
  z uuid:='99500000-0000-4000-8000-000000000002';
  k uuid; g uuid; next_g uuid; p uuid;
begin
  select id into strict k from public.catalogue_countries where name='Fixture Country';
  select id into strict p from public.cities where name='Paris' and country='France';
  perform set_config('request.jwt.claim.sub',m::text,true);
  if not public.has_catalogue_city_scope(z) then raise exception 'FAIL: new city missing from country scope'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  select id into strict g from public.catalogue_admin_scopes where user_id=m and country_id=k and revoked_at is null;
  perform public.revoke_catalogue_admin_scope(g,'Country assignment ended');
  begin
    perform public.revoke_catalogue_admin_scope(g,'Repeat');
    raise exception using errcode='XX000',message='FAIL: revoked audit overwritten';
  exception when raise_exception then if sqlerrm<>'This assignment is no longer active.' then raise; end if; end;
  if not exists(select 1 from public.catalogue_admin_scopes where id=g and revoked_by=a and revoke_reason='Country assignment ended')
  then raise exception 'FAIL: revoke history'; end if;
  perform set_config('request.jwt.claim.sub',m::text,true);
  if public.has_catalogue_city_scope(y) or public.has_catalogue_city_scope(z)
    or not public.has_catalogue_city_scope(x) or not public.has_catalogue_city_scope(p)
  then raise exception 'FAIL: revocation or overlapping independent assignment'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  next_g:=public.grant_catalogue_admin_scope(m,'country',k,'Reappointment');
  if next_g=g or (select count(*) from public.catalogue_admin_scopes where subject_user_id=m and country_id=k)<>2
  then raise exception 'FAIL: reappointment erased audit'; end if;
  perform set_config('request.jwt.claim.sub',m::text,true);
  if not public.has_catalogue_city_scope(z) then raise exception 'FAIL: reappointment missing'; end if;
  perform set_config('request.jwt.claim.sub','',true);
  if public.has_catalogue_city_scope(x) then raise exception 'FAIL: unsigned caller scoped'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: scoped administrator foundation, geographic inheritance, global-only appointments, revocation and audit isolation' as result;
