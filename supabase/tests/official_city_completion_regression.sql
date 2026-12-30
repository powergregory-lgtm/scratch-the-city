-- Test the real official city completion migration in the disposable database.
-- Seed cities/activities and one previous completion were created before the
-- migration by run_catalogue_test.sh. Never run this file in the main project.

\echo Checking official membership bootstrap and explicit client grants
do $$
begin
  if exists (select 1 from public.activities where is_official_city_list is distinct from (publication_status='published')) then
    raise exception 'FAIL: initial membership does not match pre-existing published activities';
  end if;
  if exists(select 1 from public.user_city_completions) then
    raise exception 'FAIL: migration manufactured achievements';
  end if;
  if not exists (select 1 from public.completions
    where user_id='00000000-0000-4000-8000-000000000001' and activity_id='85000000-0000-4000-8000-000000000001') then
    raise exception 'FAIL: pre-existing completion lost';
  end if;
  if not (select relrowsecurity from pg_catalog.pg_class where oid='public.user_city_completions'::regclass)
      or has_table_privilege('anon','public.user_city_completions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      or has_table_privilege('authenticated','public.user_city_completions','INSERT,UPDATE,DELETE,TRUNCATE')
      or has_any_column_privilege('authenticated','public.user_city_completions','INSERT,UPDATE')
      or has_function_privilege('anon','public.confirm_city_completion(uuid)','EXECUTE')
      or not has_function_privilege('authenticated','public.confirm_city_completion(uuid)','EXECUTE') then
    raise exception 'FAIL: city achievement client permission boundary';
  end if;
end;
$$;

-- Newly published items are discoverable but not automatic city-list members.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
insert into public.activities(id,city_id,title,publication_status) values
 ('85000000-0000-4000-8000-000000000004','84000000-0000-4000-8000-000000000001','New extended discovery','published'),
 ('85000000-0000-4000-8000-000000000005','84000000-0000-4000-8000-000000000001','Future draft','draft');
do $$
begin
  if (select count(*) from public.activities where city_id='84000000-0000-4000-8000-000000000001' and is_official_city_list and publication_status='published')<>2
      or exists(select 1 from public.activities where id in ('85000000-0000-4000-8000-000000000004','85000000-0000-4000-8000-000000000005') and is_official_city_list) then
    raise exception 'FAIL: new activity was automatically added to official city list';
  end if;
end;
$$;
reset role;

\echo Checking ordinary member eligibility and independent achievement
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
begin
  if not exists (select 1 from public.activities where id='85000000-0000-4000-8000-000000000004' and not is_official_city_list) then
    raise exception 'FAIL: published unselected item not readable';
  end if;
  update public.activities set is_official_city_list=true where id='85000000-0000-4000-8000-000000000004';
  if found then raise exception 'FAIL: a regular member edited official city membership'; end if;
  begin
    insert into public.user_city_completions(user_id,city_id,completed_item_count,completed_activity_ids)
    values(auth.uid(),'84000000-0000-4000-8000-000000000001',1,array['85000000-0000-4000-8000-000000000001'::uuid]);
    raise exception using errcode='XX000',message='FAIL: member fabricated city achievement';
  exception when insufficient_privilege then null; end;
  begin
    perform public.confirm_city_completion('84000000-0000-4000-8000-000000000001');
    raise exception using errcode='XX000',message='FAIL: incomplete city achievement confirmed';
  exception when raise_exception then
    if SQLERRM <> 'Complete every experience on the official city list before confirming it.' then raise; end if;
  end;
  begin
    perform public.confirm_city_completion('84000000-0000-4000-8000-000000000002');
    raise exception using errcode='XX000',message='FAIL: empty city achievement confirmed';
  exception when raise_exception then
    if SQLERRM <> 'This city does not have an official published list yet.' then raise; end if;
  end;
end;
$$;
select public.complete_experience('85000000-0000-4000-8000-000000000002');
do $$
declare
  v_city uuid := '84000000-0000-4000-8000-000000000001';
  v jsonb;
  v_points integer := (select count(*) from public.point_transactions where user_id=auth.uid());
  v_saves integer := (select count(*) from public.list_activities);
  v_done integer := (select count(*) from public.completions where user_id=auth.uid());
begin
  v := public.confirm_city_completion(v_city);
  if not (v->>'success')::boolean or (v->>'completed_item_count')::integer<>2
    or v->'completed_activity_ids' is distinct from jsonb_build_array(
      '85000000-0000-4000-8000-000000000001','85000000-0000-4000-8000-000000000002') then
    raise exception 'FAIL: inaccurate official city snapshot';
  end if;
  if exists(select 1 from public.user_saved_cities where city_id=v_city)
    or exists(select 1 from public.user_city_visits where city_id=v_city)
    or (select count(*) from public.point_transactions where user_id=auth.uid())<>v_points
    or (select count(*) from public.list_activities)<>v_saves
    or (select count(*) from public.completions where user_id=auth.uid())<>v_done then
    raise exception 'FAIL: city confirmation affected visits, saves, completions or rewards';
  end if;
  if public.confirm_city_completion(v_city) is distinct from v then
    raise exception 'FAIL: repeated confirmation changed earned snapshot';
  end if;
  begin
    delete from public.user_city_completions where city_id=v_city;
    raise exception using errcode='XX000',message='FAIL: client deleted earned city achievement';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists(select 1 from public.user_city_completions) then
    raise exception 'FAIL: another member can read private city achievements';
  end if;
  begin
    perform public.confirm_city_completion('84000000-0000-4000-8000-000000000001');
    raise exception using errcode='XX000',message='FAIL: another member earned someone else''s achievement';
  exception when raise_exception then
    if SQLERRM <> 'Complete every experience on the official city list before confirming it.' then raise; end if;
  end;
end;
$$;
reset role;

\echo Checking retained city achievement after editorial changes and undo
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
update public.activities set is_official_city_list=true where id='85000000-0000-4000-8000-000000000004';
update public.activities set is_official_city_list=true where id='85000000-0000-4000-8000-000000000005';
update public.activities set publication_status='archived' where id='85000000-0000-4000-8000-000000000001';
do $$
begin
  if (select count(*) from public.activities where city_id='84000000-0000-4000-8000-000000000001' and publication_status='published' and is_official_city_list)<>2 then
    raise exception 'FAIL: admin membership or draft/archived eligibility';
  end if;
  if exists(select 1 from public.user_city_completions) then
    raise exception 'FAIL: catalogue administrator can read another member achievement';
  end if;
end;
$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.return_experience_to_list('85000000-0000-4000-8000-000000000002');
do $$
declare
  v_city uuid := '84000000-0000-4000-8000-000000000001';
  v jsonb := public.confirm_city_completion(v_city);
begin
  if (v->>'completed_item_count')::integer<>2
    or v->'completed_activity_ids' is distinct from jsonb_build_array(
      '85000000-0000-4000-8000-000000000001','85000000-0000-4000-8000-000000000002')
    or (v->>'completed_at')::timestamptz is distinct from
      (select completed_at from public.user_city_completions where user_id=auth.uid() and city_id=v_city) then
    raise exception 'FAIL: earned city snapshot lost after editorial changes or return-to-list';
  end if;
end;
$$;
reset role;

set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$
begin
  begin
    perform public.confirm_city_completion('84000000-0000-4000-8000-000000000001');
    raise exception using errcode='XX000',message='FAIL: anonymous RPC access';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
\echo PASS: official city membership and retained private city completion checks
