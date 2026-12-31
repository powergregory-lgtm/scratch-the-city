-- Run only in the disposable fixture, after the draft editor tests.
create temp table editorial_baseline as
select (select count(*) from public.activities where publication_status='published') as published,
       (select count(*) from public.activities where publication_status='published' and is_official_city_list) as official,
       (select count(*) from public.list_activities) as saved,
       (select count(*) from public.community_posts) as posts,
       (select count(*) from public.travel_plan_activities) as plan_items,
       (select count(*) from public.point_transactions) as points,
       (select jsonb_agg(to_jsonb(c) order by c.id) from public.completions c) as completions,
       (select jsonb_agg(to_jsonb(c) order by c.user_id,c.city_id) from public.user_city_completions c) as city_achievements;

-- Test-only helper uses exactly the RPC's required review snapshot.
create function public.fixture_editorial_expected(p_id uuid) returns jsonb
language sql stable set search_path='' as $snapshot$
  select jsonb_build_object(
    'city_id',a.city_id,'title',a.title,'description',a.description,'category',a.category,
    'estimated_minutes',a.estimated_minutes,'address',a.address,'website_url',a.website_url,'image_url',a.image_url,
    'publication_status',a.publication_status,'verification_status',a.verification_status,
    'is_official_city_list',a.is_official_city_list)
  from public.activities a where a.id=p_id;
$snapshot$;
grant execute on function public.fixture_editorial_expected(uuid) to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $test$
declare
  v_admin uuid := auth.uid();
  v_id uuid;
  v_duplicate uuid;
  v_other_city uuid;
  v_legacy uuid;
  v_snapshot jsonb;
  v_result jsonb;
  v_changed integer;
begin
  select id into strict v_id from public.activities where title='Fixture private garden walk';
  select id into v_legacy from public.activities where publication_status='published'
    and verification_status='unverified' and is_official_city_list limit 1;
  if v_legacy is null then raise exception 'FAIL: legacy official fixture unavailable'; end if;

  -- The existing UI-compatible private draft insert remains allowed;
  -- two drafts with equivalent titles may be reviewed independently.
  insert into public.activities(city_id,title,description,category,estimated_minutes,publication_status,verification_status,is_official_city_list,verified_at,verified_by)
    values('10000000-0000-4000-8000-000000000001','  ＦＩＸＴＵＲＥ  PRIVATE GARDEN WALK  ','Duplicate candidate','Outdoors',100,'draft','unverified',false,null,null)
    returning id into v_duplicate;
  insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list,verified_at,verified_by)
    values('84000000-0000-4000-8000-000000000001','Fixture private garden walk','draft','unverified',false,null,null)
    returning id into v_other_city;

  -- Neither a trusted admin client nor an ordinary member can directly
  -- bypass the editorial state boundary.
  begin
    update public.activities set publication_status='published' where id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct client publication succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.activities(city_id,title,publication_status) values
      ('10000000-0000-4000-8000-000000000001','Direct client publication','published');
    raise exception using errcode='XX000',message='FAIL: direct published insert succeeded';
  exception when insufficient_privilege then null;
  end;
  update public.activities set title='Unauthorized direct published edit' where id=v_legacy;
  get diagnostics v_changed=row_count;
  if v_changed<>0 then raise exception 'FAIL: direct client could edit published catalogue'; end if;

  begin
    perform public.apply_catalogue_editorial_action(v_id,'publish',public.fixture_editorial_expected(v_id));
    raise exception using errcode='XX000',message='FAIL: unverified draft published';
  exception when raise_exception then
    if sqlerrm<>'Verify the private draft before publishing it.' then raise; end if;
  end;

  v_snapshot:=public.fixture_editorial_expected(v_id);
  update public.activities set description='Reviewed and updated' where id=v_id and publication_status='draft'
    and verification_status='unverified' and not is_official_city_list;
  get diagnostics v_changed=row_count;
  if v_changed<>1 then raise exception 'FAIL: existing draft editor no longer works'; end if;
  begin
    perform public.apply_catalogue_editorial_action(v_id,'verify',v_snapshot);
    raise exception using errcode='XX000',message='FAIL: stale review verified';
  exception when raise_exception then
    if sqlerrm<>'This experience has changed. Refresh and review it before continuing.' then raise; end if;
  end;

  v_result:=public.apply_catalogue_editorial_action(v_id,'verify',public.fixture_editorial_expected(v_id));
  if v_result->>'success'<>'true' or not exists(select 1 from public.activities
    where id=v_id and publication_status='draft' and verification_status='verified'
      and verified_by=v_admin and verified_at is not null and not is_official_city_list) then
    raise exception 'FAIL: verification did not retain private draft';
  end if;
  update public.activities set description='Should remain locked' where id=v_id;
  get diagnostics v_changed=row_count;
  if v_changed<>0 then raise exception 'FAIL: verified draft editable directly'; end if;

  perform public.apply_catalogue_editorial_action(v_id,'return_to_review',public.fixture_editorial_expected(v_id));
  if not exists(select 1 from public.activities where id=v_id and publication_status='draft'
    and verification_status='unverified' and verified_at is null and verified_by is null and not is_official_city_list) then
    raise exception 'FAIL: return to editing failed';
  end if;
  update public.activities set description='Final reviewed description' where id=v_id;
  get diagnostics v_changed=row_count;
  if v_changed<>1 then raise exception 'FAIL: returned draft not editable'; end if;
  perform public.apply_catalogue_editorial_action(v_id,'verify',public.fixture_editorial_expected(v_id));
  perform public.apply_catalogue_editorial_action(v_id,'publish',public.fixture_editorial_expected(v_id));
  if not exists(select 1 from public.activities where id=v_id and publication_status='published'
    and verification_status='verified' and not is_official_city_list and verified_by=v_admin) then
    raise exception 'FAIL: publication auto-added official membership or lost verification';
  end if;

  perform public.apply_catalogue_editorial_action(v_id,'add_official',public.fixture_editorial_expected(v_id));
  if not exists(select 1 from public.activities where id=v_id and is_official_city_list and publication_status='published') then
    raise exception 'FAIL: explicit official membership';
  end if;
  perform public.apply_catalogue_editorial_action(v_id,'remove_official',public.fixture_editorial_expected(v_id));
  if not exists(select 1 from public.activities where id=v_id and not is_official_city_list and publication_status='published') then
    raise exception 'FAIL: removing official membership changed publication';
  end if;

  perform public.apply_catalogue_editorial_action(v_legacy,'verify',public.fixture_editorial_expected(v_legacy));
  if not exists(select 1 from public.activities where id=v_legacy and publication_status='published'
    and verification_status='verified' and is_official_city_list and verified_by=v_admin) then
    raise exception 'FAIL: verifying legacy official item changed official membership';
  end if;

  perform public.apply_catalogue_editorial_action(v_duplicate,'verify',public.fixture_editorial_expected(v_duplicate));
  begin
    perform public.apply_catalogue_editorial_action(v_duplicate,'publish',public.fixture_editorial_expected(v_duplicate));
    raise exception using errcode='XX000',message='FAIL: normalized same-city duplicate published';
  exception when raise_exception then
    if sqlerrm<>'A published experience already has this title in the same city. Review the existing entry before publishing.' then raise; end if;
  end;
  if not exists(select 1 from public.activities where id=v_duplicate and publication_status='draft'
    and verification_status='verified' and not is_official_city_list) then
    raise exception 'FAIL: duplicate refusal altered the draft';
  end if;
  perform public.apply_catalogue_editorial_action(v_other_city,'verify',public.fixture_editorial_expected(v_other_city));
  perform public.apply_catalogue_editorial_action(v_other_city,'publish',public.fixture_editorial_expected(v_other_city));

  begin
    perform public.apply_catalogue_editorial_action(v_id,'return_to_review',public.fixture_editorial_expected(v_id));
    raise exception using errcode='XX000',message='FAIL: published item downgraded to draft review';
  exception when raise_exception then
    if sqlerrm<>'Only a verified private draft can return to editing.' then raise; end if;
  end;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $test$
declare v_id uuid;
begin
  select id into strict v_id from public.activities where title='Fixture private garden walk' and city_id='10000000-0000-4000-8000-000000000001';
  if exists(select 1 from public.activities where publication_status='draft') then
    raise exception 'FAIL: ordinary member can view private drafts';
  end if;
  begin
    perform public.apply_catalogue_editorial_action(v_id,'add_official','{}'::jsonb);
    raise exception using errcode='XX000',message='FAIL: ordinary member used editorial RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;

set role anon;
select set_config('request.jwt.claim.sub','',false);
do $test$
begin
  if (select count(*) from public.activities where title='Fixture private garden walk')<>2 then
    raise exception 'FAIL: published experiences not publicly visible';
  end if;
  begin
    perform public.apply_catalogue_editorial_action(null,'verify','{}'::jsonb);
    raise exception using errcode='XX000',message='FAIL: anonymous editorial action';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;

do $test$
declare b editorial_baseline%rowtype;
begin
  select * into strict b from editorial_baseline;
  if (select count(*) from public.activities where publication_status='published')<>b.published+2
    or (select count(*) from public.activities where publication_status='published' and is_official_city_list)<>b.official
    or (select count(*) from public.list_activities)<>b.saved
    or (select count(*) from public.community_posts)<>b.posts
    or (select count(*) from public.travel_plan_activities)<>b.plan_items
    or (select count(*) from public.point_transactions)<>b.points
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.completions c) is distinct from b.completions
    or (select jsonb_agg(to_jsonb(c) order by c.user_id,c.city_id) from public.user_city_completions c) is distinct from b.city_achievements then
      raise exception 'FAIL: editorial actions changed unrelated records or achieved city snapshots';
  end if;
  -- Even a trusted SQL owner cannot create a duplicate published title
  -- in the same city once the unique partial index is present.
  begin
    insert into public.activities(city_id,title,publication_status) values
      ('10000000-0000-4000-8000-000000000001','fixture  private garden walk','published');
    raise exception using errcode='XX000',message='FAIL: published title unique index not enforced';
  exception when unique_violation then null;
  end;
end;
$test$;
select 'PASS: controlled catalogue verification, publication, official membership and duplicate safeguards' as result;
