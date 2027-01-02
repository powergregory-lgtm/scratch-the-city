-- Disposable test only; rolls back all geographic records and grants.
begin;
-- An earlier notification regression intentionally retains a second global
-- administrator (fixture suffix 003). Use a new, unassigned member instead.
insert into auth.users(id) values('84500000-0000-4000-8000-000000000001');
insert into public.profiles(id,is_public,username)
values('84500000-0000-4000-8000-000000000001',false,'fixture-geography-member');
set role anon;
do $test$
begin
 if has_function_privilege('anon','public.manage_catalogue_geography(text,text,uuid,uuid,uuid,uuid,text,text)','EXECUTE')
 or has_table_privilege('anon','public.catalogue_geography_edits','SELECT') then
   raise exception 'FAIL: anonymous geography access';
 end if;
end;
$test$;
reset role;
set role authenticated;
do $test$
declare
  global_id uuid:='00000000-0000-4000-8000-000000000001';
  country_admin uuid:='00000000-0000-4000-8000-000000000002';
  member_id uuid:='84500000-0000-4000-8000-000000000001';
  region_admin uuid:='00000000-0000-4000-8000-000000000004';
  country_id uuid; north_id uuid; south_id uuid; france_id uuid; foreign_region uuid;
  city_id uuid; existing_city uuid:='84000000-0000-4000-8000-000000000001'; fixture_country uuid; fixture_region uuid;
  city_snapshot jsonb; activity_snapshot jsonb; updated jsonb; audit_count integer;
begin
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  if public.is_catalogue_admin() is distinct from false then
    raise exception 'FAIL: geography member fixture is not an ordinary member';
  end if;
  begin
    perform public.manage_catalogue_geography('create_country','Forbidden',null,null,null,null,null,'Member attempt');
    raise exception using errcode='XX000',message='FAIL: member creates country';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  country_id:=(public.manage_catalogue_geography('create_country','  Test   Geography ',null,null,null,null,null,'Verified test country')->>'id')::uuid;
  if not exists(select 1 from public.catalogue_countries k where k.id=country_id and k.name='Test Geography') then
    raise exception 'FAIL: normalized country creation'; end if;
  begin
    perform public.manage_catalogue_geography('create_country','test geography',null,null,null,null,null,'Duplicate');
    raise exception using errcode='XX000',message='FAIL: duplicate country';
  exception when raise_exception then if sqlerrm<>'This canonical geography already exists. Review the existing entry.' then raise; end if; end;
  north_id:=(public.manage_catalogue_geography('create_region','North',country_id,null,null,null,'Province','Verified north')->>'id')::uuid;
  south_id:=(public.manage_catalogue_geography('create_region','South',country_id,null,null,null,'Province','Verified south')->>'id')::uuid;
  select id into strict france_id from public.catalogue_countries where name='France';
  foreign_region:=(public.manage_catalogue_geography('create_region','North',france_id,null,null,null,'Region','Verified foreign region')->>'id')::uuid;
  begin
    perform public.manage_catalogue_geography('create_region',' north ',country_id,null,null,null,'Province','Duplicate');
    raise exception using errcode='XX000',message='FAIL: duplicate region';
  exception when raise_exception then if sqlerrm<>'This canonical geography already exists. Review the existing entry.' then raise; end if; end;
  begin
    perform public.manage_catalogue_geography('create_city','Wrong region',country_id,foreign_region,null,null,null,'Cross country');
    raise exception using errcode='XX000',message='FAIL: cross-country creation';
  exception when raise_exception then if sqlerrm<>'The selected region must belong to the selected country.' then raise; end if; end;
  city_id:=(public.manage_catalogue_geography('create_city','New City',country_id,null,null,null,null,'Verified city')->>'id')::uuid;
  if not exists(select 1 from public.cities c where c.id=city_id and c.name='New City' and c.country='Test Geography' and c.region_id is null and c.slug='city-'||city_id::text)
  then raise exception 'FAIL: canonical city creation'; end if;
  begin
    perform public.manage_catalogue_geography('create_city','new city',country_id,north_id,null,null,null,'Duplicate');
    raise exception using errcode='XX000',message='FAIL: ambiguous city duplicate';
  exception when raise_exception then if sqlerrm<>'A city with this name already exists in this geography. Review the existing city first.' then raise; end if; end;

  -- Already-appointed country and region administrators inherit the correct
  -- cities dynamically. A city grant remains independent of the region.
  perform public.grant_catalogue_admin_scope(country_admin,'country',country_id,'Country fixture');
  perform public.grant_catalogue_admin_scope(region_admin,'region',north_id,'Region fixture');
  perform set_config('request.jwt.claim.sub',country_admin::text,true);
  if not public.has_catalogue_city_scope(city_id) then raise exception 'FAIL: country admin inheritance'; end if;
  begin
    perform public.manage_catalogue_geography('create_city','Forbidden',country_id,north_id,null,null,null,'Country attempt');
    raise exception using errcode='XX000',message='FAIL: scoped country creation';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',region_admin::text,true);
  if public.has_catalogue_city_scope(city_id) then raise exception 'FAIL: region admin inherited unmapped city'; end if;
  begin
    perform public.manage_catalogue_geography('map_city_region',null,country_id,north_id,city_id,null,null,'Escalation attempt');
    raise exception using errcode='XX000',message='FAIL: scoped self escalation';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from public.catalogue_geography_edits) then raise exception 'FAIL: scoped private geography audit'; end if;

  perform set_config('request.jwt.claim.sub',global_id::text,true);
  perform public.manage_catalogue_geography('map_city_region',null,country_id,north_id,city_id,null,null,'Verified regional mapping');
  perform set_config('request.jwt.claim.sub',region_admin::text,true);
  if not public.has_catalogue_city_scope(city_id) then raise exception 'FAIL: mapped existing city not inherited'; end if;
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  perform public.manage_catalogue_geography('create_city','North Future City',country_id,north_id,null,null,null,'Verified future regional city');
  perform set_config('request.jwt.claim.sub',region_admin::text,true);
  if not exists(select 1 from public.cities c where c.name='North Future City' and public.has_catalogue_city_scope(c.id))
  then raise exception 'FAIL: future city not inherited'; end if;
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  begin
    perform public.manage_catalogue_geography('map_city_region',null,country_id,south_id,city_id,null,null,'Stale');
    raise exception using errcode='XX000',message='FAIL: stale region change';
  exception when raise_exception then if sqlerrm<>'City geography changed. Refresh and review again.' then raise; end if; end;
  begin
    perform public.manage_catalogue_geography('map_city_region',null,country_id,foreign_region,city_id,north_id,null,'Cross country');
    raise exception using errcode='XX000',message='FAIL: cross-country remap';
  exception when raise_exception then if sqlerrm<>'The selected region must belong to the selected country.' then raise; end if; end;
  perform public.manage_catalogue_geography('map_city_region',null,country_id,south_id,city_id,north_id,null,'Verified correction');
  perform set_config('request.jwt.claim.sub',region_admin::text,true);
  if public.has_catalogue_city_scope(city_id) then raise exception 'FAIL: old region retains authority'; end if;
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  perform public.grant_catalogue_admin_scope(region_admin,'city',city_id,'Independent city assignment');
  perform public.manage_catalogue_geography('map_city_region',null,country_id,null,city_id,south_id,null,'Verified unmapping');
  perform set_config('request.jwt.claim.sub',region_admin::text,true);
  if not public.has_catalogue_city_scope(city_id) then raise exception 'FAIL: independent city authority lost'; end if;
  perform set_config('request.jwt.claim.sub',country_admin::text,true);
  if not public.has_catalogue_city_scope(city_id) then raise exception 'FAIL: country authority lost'; end if;
  perform set_config('request.jwt.claim.sub',global_id::text,true);

  -- Map a pre-existing city with its activities. All original fields except
  -- region_id and all attached activities must be identical.
  select to_jsonb(c)-'region_id' into strict city_snapshot from public.cities c where c.id=existing_city;
  select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]') into activity_snapshot from public.activities a where a.city_id=existing_city;
  select id into strict fixture_country from public.catalogue_countries where name=city_snapshot->>'country';
  fixture_region:=(public.manage_catalogue_geography('create_region','Fixture Verified',fixture_country,null,null,null,'Region','Existing city mapping')->>'id')::uuid;
  perform public.manage_catalogue_geography('map_city_region',null,fixture_country,fixture_region,existing_city,null,null,'Verified existing city');
  if (select to_jsonb(c)-'region_id' from public.cities c where c.id=existing_city) is distinct from city_snapshot
    or (select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]') from public.activities a where a.city_id=existing_city) is distinct from activity_snapshot
  then raise exception 'FAIL: original city or experiences changed'; end if;
  select count(*) into audit_count from public.catalogue_geography_edits;
  if audit_count<>11 or not exists(select 1 from public.catalogue_geography_edits e where e.target_id=city_id
    and e.action='map_city_region' and e.actor_id=global_id and e.before_state->>'region_id'=north_id::text
    and e.after_state->>'region_id'=south_id::text and e.reason='Verified correction')
  then raise exception 'FAIL: geography audit count or snapshots: %',audit_count; end if;
  begin
    update public.catalogue_geography_edits set reason='Tampered';
    raise exception using errcode='XX000',message='FAIL: global client edited audit';
  exception when insufficient_privilege then null; end;
  begin
    update public.cities set region_id=null where id=existing_city;
    raise exception using errcode='XX000',message='FAIL: global client bypassed management';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  if exists(select 1 from public.catalogue_geography_edits) then raise exception 'FAIL: member sees private geography audit'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: global geography management, canonical duplicate protection, region inheritance, audit and scope isolation' as result;
