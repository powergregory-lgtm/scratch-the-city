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
\echo PASS: synthetic catalogue fixture regression checks
