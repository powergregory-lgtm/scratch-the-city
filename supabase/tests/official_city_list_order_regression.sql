-- Disposable test only. No live data; rollback all fixture changes.
begin;
insert into auth.users(id) values
 ('84700000-0000-4000-8000-000000000001'),
 ('84700000-0000-4000-8000-000000000002');
insert into public.profiles(id,is_public,username) values
 ('84700000-0000-4000-8000-000000000001',false,'fixture-city-order-member'),
 ('84700000-0000-4000-8000-000000000002',false,'fixture-city-order-region');
set role anon;
do $test$
begin
  if has_function_privilege('anon','public.read_official_city_list_order(uuid)','EXECUTE')
    or has_function_privilege('anon','public.set_official_city_list_order(uuid,uuid[],uuid[],text)','EXECUTE')
    or has_table_privilege('anon','public.catalogue_city_list_order_revisions','SELECT')
  then raise exception 'FAIL: anonymous city list order access'; end if;
end;
$test$;
reset role;
set role authenticated;
do $test$
declare
  global_id uuid:='00000000-0000-4000-8000-000000000001';
  country_admin uuid:='00000000-0000-4000-8000-000000000002';
  city_admin uuid:='00000000-0000-4000-8000-000000000004';
  member_id uuid:='84700000-0000-4000-8000-000000000001';
  region_admin uuid:='84700000-0000-4000-8000-000000000002';
  country_id uuid; region_id uuid; x uuid; y uuid;
  a uuid; b uuid; c uuid; d uuid; outsider uuid; draft uuid; nonofficial uuid;
  prior uuid[]; desired uuid[]; current_ids uuid[]; reversed uuid[]; snapshot jsonb;
  country_grant uuid; city_grant uuid; region_grant uuid;
  i int;
begin
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  country_id:=(public.manage_catalogue_geography('create_country','Fixture ordering country',null,null,null,null,null,'Order test')->>'id')::uuid;
  region_id:=(public.manage_catalogue_geography('create_region','Fixture ordering region',country_id,null,null,null,'Region','Order test')->>'id')::uuid;
  x:=(public.manage_catalogue_geography('create_city','Fixture ordering city',country_id,region_id,null,null,null,'Order test')->>'id')::uuid;
  y:=(public.manage_catalogue_geography('create_city','Fixture ordering outside city',country_id,null,null,null,null,'Order test')->>'id')::uuid;
  if public.read_official_city_list_order(x) is distinct from '{}'::uuid[] then
    raise exception 'FAIL: empty city not empty'; end if;
  -- Exercise the existing verification, publication and official admission path.
  for i in 1..6 loop
    insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
      values(case when i=4 then y else x end,'Order fixture '||i,'draft','unverified',false) returning id into a;
    if i=5 then draft:=a; continue; end if;
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=a;
    perform public.apply_catalogue_editorial_action(a,'verify',snapshot);
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=a;
    perform public.apply_catalogue_editorial_action(a,'publish',snapshot);
    if i=6 then nonofficial:=a; continue; end if;
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=a;
    perform public.apply_catalogue_editorial_action(a,'add_official',snapshot);
    if i=4 then outsider:=a; end if;
  end loop;
  select array_agg(r.id order by r.created_at,r.id) into prior from public.activities r
    where r.city_id=x and r.publication_status='published' and r.is_official_city_list;
  if cardinality(prior)<>3 or public.read_official_city_list_order(x) is distinct from prior
    or public.read_official_city_list_order(y) is distinct from array[outsider]
  then raise exception 'FAIL: deterministic baseline or membership isolation'; end if;
  a:=prior[1]; b:=prior[2]; c:=prior[3]; desired:=array[c,a,b];
  country_grant:=public.grant_catalogue_admin_scope(country_admin,'country',country_id,'Order test country scope');
  city_grant:=public.grant_catalogue_admin_scope(city_admin,'city',x,'Order test city scope');
  region_grant:=public.grant_catalogue_admin_scope(region_admin,'region',region_id,'Order test region scope');
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  if public.read_official_city_list_order(x) is distinct from prior or
    exists(select 1 from public.catalogue_city_list_order_revisions)
  then raise exception 'FAIL: member read contract'; end if;
  begin
    perform public.set_official_city_list_order(x,prior,desired,'Unauthorised');
    raise exception using errcode='XX000',message='FAIL: ordinary member reordered';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',city_admin::text,true);
  begin
    perform public.set_official_city_list_order(y,array[outsider],array[outsider],'Wrong city');
    raise exception using errcode='XX000',message='FAIL: city admin outside scope';
  exception when insufficient_privilege then null; end;
  -- Reject duplicates, missing, foreign, draft, nonofficial and null IDs.
  foreach d in array array[b,outsider,draft,nonofficial,null::uuid] loop
    begin
      perform public.set_official_city_list_order(x,prior,array[c,b,d],'Bad list');
      raise exception using errcode='XX000',message='FAIL: invalid permutation accepted';
    exception when raise_exception then
      if sqlerrm<>'Reorder each current official experience exactly once.' then raise; end if;
    end;
  end loop;
  begin
    perform public.set_official_city_list_order(x,prior,array[c,b],'Bad length');
    raise exception using errcode='XX000',message='FAIL: missing item accepted';
  exception when raise_exception then
    if sqlerrm<>'Reorder each current official experience exactly once.' then raise; end if;
  end;
  begin
    perform public.set_official_city_list_order(x,prior,desired,'   ');
    raise exception using errcode='XX000',message='FAIL: missing reason accepted';
  exception when raise_exception then
    if sqlerrm<>'Record a reason for this editorial order (1–2000 characters).' then raise; end if;
  end;
  if public.set_official_city_list_order(x,prior,desired,'Encourage varied experiences') is distinct from desired
  then raise exception 'FAIL: city order save'; end if;
  if not exists(select 1 from public.catalogue_city_list_order_revisions h where h.city_id=x and h.revision=1 and h.edited_by=city_admin and h.previous_activity_ids=prior and h.ordered_activity_ids=desired)
  then raise exception 'FAIL: city order audit'; end if;
  begin
    perform public.set_official_city_list_order(x,prior,array[b,c,a],'Stale screen');
    raise exception using errcode='XX000',message='FAIL: stale order accepted';
  exception when raise_exception then
    if sqlerrm<>'The official city list changed. Refresh and review the current order.' then raise; end if;
  end;
  begin
    perform public.set_official_city_list_order(x,desired,desired,'No change');
    raise exception using errcode='XX000',message='FAIL: no-op accepted';
  exception when raise_exception then
    if sqlerrm<>'The official city list is already in that order.' then raise; end if;
  end;
  -- Even an assigned administrator cannot directly rewrite revision history.
  begin
    update public.catalogue_city_list_order_revisions set reason='Tampered';
    raise exception using errcode='XX000',message='FAIL: direct audit update';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',region_admin::text,true);
  reversed:=array[b,a,c];
  if public.set_official_city_list_order(x,desired,reversed,'Region ordering') is distinct from reversed then
    raise exception 'FAIL: region scope'; end if;
  begin
    perform public.set_official_city_list_order(y,array[outsider],array[outsider],'Outside region');
    raise exception using errcode='XX000',message='FAIL: region admin outside scope';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',country_admin::text,true);
  if public.set_official_city_list_order(x,reversed,desired,'Country ordering') is distinct from desired then
    raise exception 'FAIL: country scope'; end if;
  -- Archive closes the gap without rewriting the saved order; restore returns
  -- to the saved relative place if the list has not been reordered meanwhile.
  select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=a;
  perform public.apply_catalogue_lifecycle_action(a,'archive',snapshot,'Order test archive');
  if public.read_official_city_list_order(x) is distinct from array[c,b] then
    raise exception 'FAIL: archive does not close numbering gap'; end if;
  begin
    perform public.set_official_city_list_order(x,desired,reversed,'Membership changed');
    raise exception using errcode='XX000',message='FAIL: stale membership accepted';
  exception when raise_exception then
    if sqlerrm<>'The official city list changed. Refresh and review the current order.' then raise; end if;
  end;
  select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=a;
  perform public.apply_catalogue_lifecycle_action(a,'restore',snapshot,'Order test restore');
  if public.read_official_city_list_order(x) is distinct from desired then
    raise exception 'FAIL: restored relative order'; end if;
  -- Admission after a saved order appends, even if the draft was created earlier.
  select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snapshot from public.activities r where id=nonofficial;
  perform public.apply_catalogue_editorial_action(nonofficial,'add_official',snapshot);
  current_ids:=array[c,a,b,nonofficial];
  if public.read_official_city_list_order(x) is distinct from current_ids then
    raise exception 'FAIL: new official experience not appended'; end if;
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  desired:=array[nonofficial,c,b,a];
  if public.set_official_city_list_order(x,current_ids,desired,'Global ordering') is distinct from desired
  then raise exception 'FAIL: global order'; end if;
  if (select count(*) from public.catalogue_city_list_order_revisions h where h.city_id=x)<>4
  then raise exception 'FAIL: revisions'; end if;
  perform public.revoke_catalogue_admin_scope(city_grant,'Order test revoke');
  perform set_config('request.jwt.claim.sub',city_admin::text,true);
  if exists(select 1 from public.catalogue_city_list_order_revisions h where h.city_id=x) then
    raise exception 'FAIL: revoked administrator reads history'; end if;
  begin
    perform public.set_official_city_list_order(x,desired,current_ids,'Revoked grant');
    raise exception using errcode='XX000',message='FAIL: revoked administrator reorders';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  if public.read_official_city_list_order(x) is distinct from desired
    or exists(select 1 from public.catalogue_city_list_order_revisions) then
    raise exception 'FAIL: member sees history or incorrect order'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: numbered official city list order, scope, membership, history and privacy';
