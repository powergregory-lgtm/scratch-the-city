-- Disposable-fixture only. Never run this script against the main database.
-- Extend the minimal fixture with the live metadata confirmed by the founder.
alter table public.activities
  add column description text,
  add column category text,
  add column image_url text,
  add column address text,
  add column website_url text,
  add column estimated_minutes integer,
  add column created_at timestamptz not null default now();

create temp table draft_editor_baseline as
select (select count(*) from public.activities) as activities,
       (select count(*) from public.activities where publication_status='published') as published,
       (select count(*) from public.activities where publication_status='published' and is_official_city_list) as official,
       (select count(*) from public.completions) as completions,
       (select count(*) from public.point_transactions) as points,
       (select count(*) from public.list_activities) as saved,
       (select count(*) from public.community_posts) as posts,
       (select count(*) from public.travel_plan_activities) as plan_items,
       (select count(*) from public.user_city_completions) as achievements;

-- The preceding first-admin test assigned only synthetic account 001.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
  v_draft_id uuid;
  v_published_id uuid;
  v_changed integer;
begin
  if not public.is_catalogue_admin() then raise exception 'FAIL: fixture administrator missing'; end if;
  insert into public.activities(city_id,title,description,category,estimated_minutes,address,website_url,
    publication_status,verification_status,is_official_city_list,verified_at,verified_by)
  values ('10000000-0000-4000-8000-000000000001','Fixture private garden','Original notes','Outdoors',90,
    'Fixture address','https://example.test/','draft','unverified',false,null,null)
  returning id into v_draft_id;
  if v_draft_id is null then raise exception 'FAIL: default draft ID missing'; end if;

  -- Exact editor-style update predicate: status, original values and verification unchanged.
  update public.activities set title='Fixture private garden walk',description='Edited notes',estimated_minutes=100
  where id=v_draft_id and publication_status='draft' and verification_status='unverified'
    and not is_official_city_list and verified_at is null and verified_by is null
    and city_id='10000000-0000-4000-8000-000000000001'
    and title='Fixture private garden' and description='Original notes' and category='Outdoors'
    and estimated_minutes=90 and address='Fixture address' and website_url='https://example.test/';
  get diagnostics v_changed=row_count;
  if v_changed<>1 then raise exception 'FAIL: administrator cannot edit draft'; end if;

  update public.activities set description='Stale edit'
  where id=v_draft_id and publication_status='draft' and description='Original notes';
  get diagnostics v_changed=row_count;
  if v_changed<>0 then raise exception 'FAIL: stale edit overwrote a draft'; end if;

  select id into v_published_id from public.activities where publication_status='published' limit 1;
  if v_published_id is null then raise exception 'FAIL: published fixture missing'; end if;
  update public.activities set title='Should not change through draft editor'
  where id=v_published_id and publication_status='draft' and verification_status='unverified'
    and not is_official_city_list and verified_at is null and verified_by is null;
  get diagnostics v_changed=row_count;
  if v_changed<>0 then raise exception 'FAIL: draft editor changed a published experience'; end if;

  if not exists(select 1 from public.activities where id=v_draft_id and title='Fixture private garden walk'
    and description='Edited notes' and estimated_minutes=100 and publication_status='draft'
    and verification_status='unverified' and not is_official_city_list and verified_at is null and verified_by is null) then
    raise exception 'FAIL: edited draft did not retain private state';
  end if;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_changed integer;
begin
  if exists(select 1 from public.activities where title='Fixture private garden walk') then
    raise exception 'FAIL: ordinary member can read private draft';
  end if;
  begin
    insert into public.activities(city_id,title,publication_status)
    values('10000000-0000-4000-8000-000000000001','Unauthorized draft','draft');
    raise exception 'FAIL: member created draft';
  exception when insufficient_privilege then null;
  end;
  update public.activities set title='Unauthorized edit' where publication_status='draft';
  get diagnostics v_changed=row_count;
  if v_changed<>0 then raise exception 'FAIL: member edited private draft'; end if;
end;
$test$;
reset role;

set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  if exists(select 1 from public.activities where title='Fixture private garden walk') then
    raise exception 'FAIL: anonymous user can read private draft';
  end if;
  begin
    insert into public.activities(city_id,title)
    values('10000000-0000-4000-8000-000000000001','Unauthorized anonymous draft');
    raise exception 'FAIL: anonymous user created draft';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;

do $test$
declare b draft_editor_baseline%rowtype;
begin
  select * into strict b from draft_editor_baseline;
  if (select count(*) from public.activities)<>b.activities+1
    or (select count(*) from public.activities where publication_status='published')<>b.published
    or (select count(*) from public.activities where publication_status='published' and is_official_city_list)<>b.official
    or (select count(*) from public.completions)<>b.completions
    or (select count(*) from public.point_transactions)<>b.points
    or (select count(*) from public.list_activities)<>b.saved
    or (select count(*) from public.community_posts)<>b.posts
    or (select count(*) from public.travel_plan_activities)<>b.plan_items
    or (select count(*) from public.user_city_completions)<>b.achievements then
      raise exception 'FAIL: draft editor changed existing member data or official list counts';
  end if;
end;
$test$;

select 'PASS: catalogue draft creation, safe editing and private visibility checks' as result;
