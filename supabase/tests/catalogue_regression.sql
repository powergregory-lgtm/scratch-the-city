-- Run after the real draft migration in the disposable fixture ONLY.
-- psql ON_ERROR_STOP must be enabled. An unexpected result raises an error.
\echo Checking existing catalogue and explicit client grants
do $$
begin
  if (select count(*) from public.activities where publication_status = 'published'
      and verification_status = 'unverified') <> 2 then
    raise exception 'FAIL: legacy published/unverified entries were not preserved';
  end if;
  if has_function_privilege('anon', 'public.complete_experience(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.complete_experience(uuid)', 'EXECUTE') then
    raise exception 'FAIL: completion RPC privileges';
  end if;
  if exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join pg_catalog.pg_roles r
    where n.nspname = 'public' and c.relkind in ('r','p')
      and r.rolname in ('anon','authenticated')
      and has_table_privilege(r.oid,c.oid,'TRUNCATE')
  ) then raise exception 'FAIL: unexpected client TRUNCATE'; end if;
end;
$$;

insert into public.catalogue_admins(user_id) values ('00000000-0000-4000-8000-000000000003');

\echo Checking editor and new-draft defaults
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
insert into public.activities(id, city_id, title)
values ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','New draft');
insert into public.catalogue_collections(id,title,publication_status)
values ('50000000-0000-4000-8000-000000000001','Two experiences','published'),
       ('50000000-0000-4000-8000-000000000002','Other collection','published');
insert into public.catalogue_collection_activities(collection_id,activity_id)
values ('50000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),
       ('50000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002');
do $$
begin
  if not exists (
    select 1 from public.activities where id = '20000000-0000-4000-8000-000000000003'
      and publication_status = 'draft' and verification_status = 'unverified'
  ) then raise exception 'FAIL: new activity defaults'; end if;
end;
$$;
reset role;

\echo Checking anonymous read boundary
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$
begin
  if (select count(*) from public.activities) <> 2 then
    raise exception 'FAIL: anonymous activity publication boundary';
  end if;
  if (select count(*) from public.catalogue_collections) <> 2 then
    raise exception 'FAIL: anonymous collection publication boundary';
  end if;
end;
$$;
reset role;

\echo Checking normal member catalogue links, list, completion and travel
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into public.list_activities(list_id,activity_id)
values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001');
select public.complete_experience('20000000-0000-4000-8000-000000000001');
insert into public.travel_plan_activities(id,plan_id,activity_id,added_by)
values ('41000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001');
insert into public.community_posts(author_id,activity_id,title)
values ('00000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Existing experience story');
do $$
begin
  if exists (select 1 from public.activities where publication_status = 'draft') then
    raise exception 'FAIL: member can see draft';
  end if;
  begin
    insert into public.activities(city_id,title) values ('10000000-0000-4000-8000-000000000001','Unauthorized');
    raise exception 'FAIL: ordinary user created catalogue entry';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.list_activities(list_id,activity_id)
    values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003');
    raise exception 'FAIL: member saved an unpublished activity';
  exception when check_violation then null; end;
  begin
    perform public.complete_experience('20000000-0000-4000-8000-000000000003');
    raise exception 'FAIL: member completed an unpublished activity via RPC';
  exception when check_violation then null; end;
  begin
    insert into public.travel_plan_activities(plan_id,activity_id,added_by)
    values ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001');
    raise exception 'FAIL: member planned an unpublished activity';
  exception when check_violation then null; end;
  begin
    insert into public.community_posts(author_id,activity_id,title)
    values ('00000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','Unpublished link');
    raise exception 'FAIL: member linked an unpublished activity';
  exception when check_violation then null; end;
end;
$$;

\echo Checking collection save and validated achievement
insert into public.user_saved_collections(user_id,collection_id)
values ('00000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001');
do $$
begin
  begin
    insert into public.user_saved_collections(user_id,collection_id,completed_at,completed_item_count)
    values ('00000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002',now(),999);
    raise exception 'FAIL: forged completion via insert';
  exception when insufficient_privilege then null; end;
  begin
    update public.user_saved_collections set completed_at = now(), completed_item_count = 999
    where collection_id = '50000000-0000-4000-8000-000000000001';
    raise exception 'FAIL: forged completion via update';
  exception when insufficient_privilege then null; end;
  begin
    perform public.confirm_collection_completion('50000000-0000-4000-8000-000000000001');
    raise exception using errcode = 'XX000', message = 'FAIL: incomplete collection confirmed';
  exception when raise_exception then null; end;
end;
$$;
select public.complete_experience('20000000-0000-4000-8000-000000000002');
do $$
declare v jsonb;
begin
  v := public.confirm_collection_completion('50000000-0000-4000-8000-000000000001');
  if (v->>'completed_item_count')::integer is distinct from 2 then
    raise exception 'FAIL: accurate collection achievement';
  end if;
  if (select count(*) from public.point_transactions where reason = 'activity_completed') <> 2 then
    raise exception 'FAIL: real completion RPC did not award exactly two base point transactions';
  end if;
  if not exists (select 1 from public.user_badges where badge_key = 'first_steps') then
    raise exception 'FAIL: real achievement badge not awarded';
  end if;
  if exists (
    select 1 from public.list_activities where activity_id = '20000000-0000-4000-8000-000000000001'
  ) then raise exception 'FAIL: real completion RPC did not remove default list entry'; end if;
end;
$$;

\echo Checking voluntary personal-goal sharing
insert into public.personal_experiences(id,user_id,title)
values ('60000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Private goal');
insert into public.community_posts(id,author_id,personal_experience_id,title)
values ('70000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','Voluntarily shared goal story');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists (select 1 from public.personal_experiences) then
    raise exception 'FAIL: another member can read private goals';
  end if;
  if not exists (select 1 from public.community_posts where id = '70000000-0000-4000-8000-000000000001') then
    raise exception 'FAIL: voluntarily shared story unavailable';
  end if;
  begin
    insert into public.community_posts(author_id,personal_experience_id,title)
    values ('00000000-0000-4000-8000-000000000002','60000000-0000-4000-8000-000000000001','Mislinked goal');
    raise exception using errcode = 'XX000', message = 'FAIL: member shared someone else''s private goal';
  exception when raise_exception then null; end;
end;
$$;
update public.travel_plan_activities set position = 5 where id = '41000000-0000-4000-8000-000000000001';
reset role;

\echo Checking archival, retained history and previously earned achievement
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
update public.activities set publication_status = 'archived' where id = '20000000-0000-4000-8000-000000000001';
update public.catalogue_collections set publication_status = 'archived' where id = '50000000-0000-4000-8000-000000000001';
do $$
begin
  begin
    delete from public.activities where id = '20000000-0000-4000-8000-000000000001';
    raise exception 'FAIL: catalogue administrator hard-deleted activity';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
do $$
begin
  begin
    delete from public.cities where id = '10000000-0000-4000-8000-000000000001';
    raise exception 'FAIL: privileged city deletion escaped guard';
  exception when sqlstate '55000' then null; end;
  if not exists (select 1 from public.completions where activity_id = '20000000-0000-4000-8000-000000000001') then
    raise exception 'FAIL: archived completion lost';
  end if;
  if not exists (select 1 from public.travel_plan_activities where position = 5) then
    raise exception 'FAIL: member travel reordering lost';
  end if;
end;
$$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
declare v jsonb;
begin
  if not exists (select 1 from public.activities where id = '20000000-0000-4000-8000-000000000001' and publication_status = 'archived') then
    raise exception 'FAIL: archived experience no longer readable in own history';
  end if;
  if not exists (select 1 from public.catalogue_collections where id = '50000000-0000-4000-8000-000000000001') then
    raise exception 'FAIL: archived saved collection no longer readable';
  end if;
  v := public.confirm_collection_completion('50000000-0000-4000-8000-000000000001');
  if (v->>'completed_item_count')::integer is distinct from 2 then
    raise exception 'FAIL: achievement snapshot changed after archival';
  end if;
end;
$$;
update public.completions set story = 'Historical story remains editable'
where activity_id = '20000000-0000-4000-8000-000000000001' and user_id = auth.uid();

\echo Checking actual rewards and return-to-list compatibility
do $$
declare v_a uuid; v_b uuid; v jsonb;
begin
  select id into v_a from public.completions where activity_id = '20000000-0000-4000-8000-000000000001' and user_id = auth.uid();
  select id into v_b from public.completions where activity_id = '20000000-0000-4000-8000-000000000002' and user_id = auth.uid();

  -- A member can still scratch an archived experience's existing memory.
  perform public.reveal_memory_reward('20000000-0000-4000-8000-000000000001');
  perform public.reveal_memory_reward('20000000-0000-4000-8000-000000000001');
  if (select count(*) from public.point_transactions where source_id = v_a and reason = 'memory_scratch_reward') <> 1 then
    raise exception 'FAIL: archived memory reward was missing or duplicated';
  end if;

  -- Both old routines must roll back completely rather than destroy an
  -- archived memory if its experience can no longer be newly saved.
  begin
    perform public.return_experience_to_list('20000000-0000-4000-8000-000000000001');
    raise exception using errcode = 'XX000', message = 'FAIL: archived return unexpectedly succeeded';
  exception when check_violation then null; end;
  begin
    perform public.undo_experience_completion('20000000-0000-4000-8000-000000000001');
    raise exception using errcode = 'XX000', message = 'FAIL: archived undo unexpectedly succeeded';
  exception when check_violation then null; end;
  if not exists (select 1 from public.completions where id = v_a)
     or (select count(*) from public.point_transactions where source_id = v_a) <> 2 then
    raise exception 'FAIL: denied archived return/undo damaged memory or rewards';
  end if;

  -- A published experience can still be returned normally. Its earned
  -- collection achievement remains a snapshot, independent of later edits.
  v := public.return_experience_to_list('20000000-0000-4000-8000-000000000002');
  if (v->>'returned_to_list')::boolean is distinct from true
     or exists (select 1 from public.completions where id = v_b)
     or exists (select 1 from public.point_transactions where source_id = v_b)
     or not exists (
       select 1 from public.list_activities where activity_id = '20000000-0000-4000-8000-000000000002'
     ) then raise exception 'FAIL: published return-to-list workflow'; end if;
  v := public.confirm_collection_completion('50000000-0000-4000-8000-000000000001');
  if (v->>'completed_item_count')::integer is distinct from 2 then
    raise exception 'FAIL: earned collection snapshot was lost on returning an item';
  end if;
end;
$$;

delete from public.community_posts where id = '70000000-0000-4000-8000-000000000001';
do $$
begin
  if not exists (select 1 from public.personal_experiences where id = '60000000-0000-4000-8000-000000000001') then
    raise exception 'FAIL: unsharing removed personal goal';
  end if;
end;
$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists (select 1 from public.activities where id = '20000000-0000-4000-8000-000000000001') then
    raise exception 'FAIL: unrelated member can browse archived activity';
  end if;
  begin
    insert into public.list_activities(list_id,activity_id)
    values ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001');
    raise exception 'FAIL: new archived save allowed';
  exception when check_violation then null; end;
  begin
    insert into public.user_saved_collections(user_id,collection_id)
    values ('00000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001');
    raise exception 'FAIL: new archived collection save allowed';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;

\echo Checking independent city saves and private city visits
-- A second fictional city makes the unauthorized inserts non-conflicting.
insert into public.cities(id,name) values ('10000000-0000-4000-8000-000000000002','Second fixture city');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
declare
  v_city uuid := '10000000-0000-4000-8000-000000000001';
  v_saved_count integer;
  v_completed_count integer;
  v_visit_time timestamptz;
  v_points_count integer;
begin
  -- Existing activity lists, completions, and rewards must not be changed.
  select count(*) into v_saved_count from public.list_activities;
  select count(*) into v_completed_count from public.completions;
  select count(*) into v_points_count from public.point_transactions where user_id = auth.uid();

  insert into public.user_city_visits (user_id,city_id) values (auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;
  select visited_at into v_visit_time from public.user_city_visits where user_id=auth.uid() and city_id=v_city;
  if v_visit_time is null or exists (select 1 from public.user_saved_cities where city_id=v_city) then
    raise exception 'FAIL: visiting a city must not save it';
  end if;
  insert into public.user_city_visits (user_id,city_id) values (auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;
  if (select visited_at from public.user_city_visits where user_id=auth.uid() and city_id=v_city) is distinct from v_visit_time then
    raise exception 'FAIL: duplicate visit altered its recorded timestamp';
  end if;

  -- Matches the API's upsert(ignoreDuplicates: true); save grant does not include update.
  insert into public.user_saved_cities(user_id,city_id) values(auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;
  insert into public.user_saved_cities(user_id,city_id) values(auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;
  if (select count(*) from public.user_saved_cities where city_id=v_city) <> 1 then
    raise exception 'FAIL: duplicate city save';
  end if;
  delete from public.user_saved_cities where user_id=auth.uid() and city_id=v_city;
  if exists (select 1 from public.user_saved_cities where city_id=v_city)
      or not exists (select 1 from public.user_city_visits where city_id=v_city) then
    raise exception 'FAIL: unsaving a city altered visit history';
  end if;
  insert into public.user_saved_cities(user_id,city_id) values(auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;
  delete from public.user_city_visits where user_id=auth.uid() and city_id=v_city;
  if exists (select 1 from public.user_city_visits where city_id=v_city)
      or not exists (select 1 from public.user_saved_cities where city_id=v_city) then
    raise exception 'FAIL: undoing a visit removed a saved city';
  end if;
  insert into public.user_city_visits(user_id,city_id) values(auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;

  if (select count(*) from public.list_activities) <> v_saved_count
      or (select count(*) from public.completions) <> v_completed_count
      or (select count(*) from public.point_transactions where user_id=auth.uid()) <> v_points_count then
    raise exception 'FAIL: city status changed individual experience or reward records';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
declare
  v_city uuid := '10000000-0000-4000-8000-000000000001';
  v_other uuid := '00000000-0000-4000-8000-000000000001';
  v_other_city uuid := '10000000-0000-4000-8000-000000000002';
begin
  if exists (select 1 from public.user_saved_cities where user_id=v_other)
      or exists (select 1 from public.user_city_visits where user_id=v_other) then
    raise exception 'FAIL: another user can read private city status';
  end if;
  begin
    insert into public.user_saved_cities(user_id,city_id) values(v_other,v_other_city)
      on conflict (user_id,city_id) do nothing;
    raise exception 'FAIL: another user can write city saves';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.user_city_visits(user_id,city_id) values(v_other,v_other_city)
      on conflict (user_id,city_id) do nothing;
    raise exception 'FAIL: another user can record city visits';
  exception when insufficient_privilege then null; end;
  delete from public.user_saved_cities where user_id=v_other and city_id=v_city;
  delete from public.user_city_visits where user_id=v_other and city_id=v_city;
  insert into public.user_saved_cities(user_id,city_id) values(auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;
  insert into public.user_city_visits(user_id,city_id) values(auth.uid(),v_city)
    on conflict (user_id,city_id) do nothing;
  if (select count(*) from public.user_saved_cities) <> 1 or (select count(*) from public.user_city_visits) <> 1 then
    raise exception 'FAIL: a second member cannot independently save and visit the same city';
  end if;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
begin
  if (select count(*) from public.user_saved_cities) <> 1 or (select count(*) from public.user_city_visits) <> 1 then
    raise exception 'FAIL: a second account changed the first member city status';
  end if;
end;
$$;
reset role;
do $$
begin
  if has_table_privilege('anon','public.user_saved_cities','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.user_city_visits','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'FAIL: anonymous role has a city-status privilege';
  end if;
end;
$$;
\echo PASS: independent saved-city and private city-visit checks
\echo Checking private side quest lifecycle and voluntary unsharing
-- Fixture-only column used by live Community post editing.
alter table public.community_posts add column if not exists updated_at timestamptz not null default now();
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
declare
  v_goal uuid := '60000000-0000-4000-8000-000000000009';
  v_before_saves integer := (select count(*) from public.list_activities);
  v_before_completions integer := (select count(*) from public.completions where user_id=auth.uid());
  v_before_points integer := (select count(*) from public.point_transactions where user_id=auth.uid());
begin
  insert into public.personal_experiences(id,user_id,title,description)
    values(v_goal,auth.uid(),'Fixture side quest','Owner-only notes');
  update public.personal_experiences set title='Edited fixture quest',status='completed',completed_at=now(),updated_at=now()
    where id=v_goal and user_id=auth.uid();
  if not exists (select 1 from public.personal_experiences where id=v_goal and status='completed' and completed_at is not null)
      or (select count(*) from public.list_activities)<>v_before_saves
      or (select count(*) from public.completions where user_id=auth.uid())<>v_before_completions
      or (select count(*) from public.point_transactions where user_id=auth.uid())<>v_before_points then
    raise exception 'FAIL: personal quest status or catalogue/reward independence';
  end if;
  begin
    update public.personal_experiences set status='planned' where id=v_goal;
    raise exception using errcode='XX000',message='FAIL: inconsistent quest status permitted';
  exception when check_violation then null; end;
  update public.personal_experiences set status='planned',completed_at=null,updated_at=now()
    where id=v_goal and user_id=auth.uid();
  insert into public.community_posts(id,author_id,personal_experience_id,activity_id,city_id,title,body,visibility) values
    ('70000000-0000-4000-8000-000000000009',auth.uid(),v_goal,null,null,'Public goal story','Explicitly shared text','public'),
    ('70000000-0000-4000-8000-000000000010',auth.uid(),v_goal,null,null,'Private goal story','Only me','private');
  begin
    insert into public.community_posts(author_id,personal_experience_id,activity_id,title)
    values(auth.uid(),v_goal,'20000000-0000-4000-8000-000000000002','Impossible dual reference');
    raise exception using errcode='XX000',message='FAIL: public catalogue link allowed on side quest';
  exception when raise_exception then
    if SQLERRM <> 'A personal side quest cannot also be linked as a public catalogue experience.' then raise; end if;
  end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists(select 1 from public.personal_experiences where id='60000000-0000-4000-8000-000000000009')
      or not exists(select 1 from public.community_posts where id='70000000-0000-4000-8000-000000000009' and activity_id is null and city_id is null)
      or exists(select 1 from public.community_posts where id='70000000-0000-4000-8000-000000000010') then
    raise exception 'FAIL: personal goal/story privacy boundary';
  end if;
  update public.personal_experiences set title='Forged edit' where id='60000000-0000-4000-8000-000000000009';
  if found then raise exception 'FAIL: member edited another private goal'; end if;
  delete from public.personal_experiences where id='60000000-0000-4000-8000-000000000009';
  if found then raise exception 'FAIL: member deleted another private goal'; end if;
  update public.community_posts set visibility='private' where id='70000000-0000-4000-8000-000000000009';
  if found then raise exception 'FAIL: member changed another member story visibility'; end if;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
update public.community_posts set visibility='private',updated_at=now()
where author_id=auth.uid() and personal_experience_id='60000000-0000-4000-8000-000000000009' and visibility in ('public','followers');
do $$
begin
  if not exists(select 1 from public.personal_experiences where id='60000000-0000-4000-8000-000000000009' and description='Owner-only notes' and status='planned' and completed_at is null)
    or (select count(*) from public.community_posts where personal_experience_id='60000000-0000-4000-8000-000000000009' and visibility='private')<>2 then
    raise exception 'FAIL: unsharing changed private goal or lost story';
  end if;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists(select 1 from public.community_posts where id in ('70000000-0000-4000-8000-000000000009','70000000-0000-4000-8000-000000000010')) then
    raise exception 'FAIL: member sees a private quest story after unsharing';
  end if;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
delete from public.community_posts where author_id=auth.uid() and id='70000000-0000-4000-8000-000000000009';
do $$
begin
  if not exists(select 1 from public.personal_experiences where id='60000000-0000-4000-8000-000000000009') then
    raise exception 'FAIL: deleting shared story deleted personal goal';
  end if;
end;
$$;
delete from public.personal_experiences where user_id=auth.uid() and id='60000000-0000-4000-8000-000000000009';
do $$
begin
  if not exists(select 1 from public.community_posts where id='70000000-0000-4000-8000-000000000010' and personal_experience_id is null and visibility='private') then
    raise exception 'FAIL: deleting goal unexpectedly deleted retained private story';
  end if;
end;
$$;
reset role;
do $$
begin
  if has_table_privilege('anon','public.personal_experiences','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'FAIL: anonymous role has private-goal access';
  end if;
end;
$$;
\echo PASS: private personal quest lifecycle and optional story privacy
\echo PASS: synthetic catalogue fixture regression checks
