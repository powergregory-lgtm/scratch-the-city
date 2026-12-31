-- Disposable synthetic fixture only; rolls back test activities and ratings.
begin;
do $fixture$
begin
  if exists(select 1 from public.experience_public_ratings) or exists(select 1 from public.experience_rating_display_settings) then
    raise exception 'FAIL: old memory ratings were publicly backfilled or display settings seeded';
  end if;
  if not exists(select 1 from public.completions where rating is not null) then
    raise exception 'FAIL: missing synthetic private-rating baseline';
  end if;
end;
$fixture$;
insert into public.activities(id,city_id,title,publication_status)
values
  ('99000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Fixture public rating experience','published'),
  ('99000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Fixture unrated experience','published'),
  ('99000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Fixture private rating draft','draft');
-- A private profile may voluntarily contribute a numeric score, without
-- exposing its identity. Sharing a journal is not a prerequisite or consent.
update public.profiles set is_public=false where id='00000000-0000-4000-8000-000000000002';

set role anon;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform 1 from public.experience_public_ratings;
    raise exception using errcode='XX000',message='FAIL: anon reads rating contributions';
  exception when insufficient_privilege then null; end;
  begin
    perform public.read_experience_rating_summaries(array['99000000-0000-4000-8000-000000000001'::uuid]);
    raise exception using errcode='XX000',message='FAIL: anon reads aggregates';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_public_experience_rating('99000000-0000-4000-8000-000000000001',5);
    raise exception using errcode='XX000',message='FAIL: anon writes rating';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.read_experience_rating_summaries(array[]::uuid[]);
    raise exception using errcode='XX000',message='FAIL: no-session aggregate read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_public_experience_rating('99000000-0000-4000-8000-000000000001',5);
    raise exception using errcode='XX000',message='FAIL: no-session rating write';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
 v_draft uuid:='99000000-0000-4000-8000-000000000003';
 v_unknown uuid:='ffffffff-ffff-4fff-8fff-ffffffffffff';
 v_row record;
begin
  select * into strict v_row from public.read_experience_rating_summaries(array[v_id,v_draft,v_unknown]);
  if v_row.activity_id<>v_id or not v_row.ratings_visible or v_row.rating_count<>0 or v_row.average_rating is not null
    or (to_jsonb(v_row)-array['activity_id','ratings_visible','rating_count','average_rating'])<>'{}'::jsonb then
    raise exception 'FAIL: unrated or private summary shape';
  end if;
  if exists(select 1 from public.read_experience_rating_summaries(array[]::uuid[])) then raise exception 'FAIL: empty request returned rows'; end if;
  if exists(select 1 from public.read_experience_rating_summaries(coalesce((select array_agg(distinct activity_id) from public.completions where rating is not null),array[]::uuid[])) where rating_count<>0 or average_rating is not null) then
    raise exception 'FAIL: private ratings were implicitly aggregated';
  end if;
  begin
    perform public.read_experience_rating_summaries(array[v_id,v_id]);
    raise exception using errcode='XX000',message='FAIL: duplicate aggregate IDs accepted';
  exception when raise_exception then if sqlerrm<>'Provide unique, valid experience IDs.' then raise; end if; end;
  begin
    perform public.read_experience_rating_summaries(array[null::uuid]);
    raise exception using errcode='XX000',message='FAIL: null aggregate ID accepted';
  exception when raise_exception then if sqlerrm<>'Provide unique, valid experience IDs.' then raise; end if; end;
  begin
    perform public.read_experience_rating_summaries(array_fill(v_id,array[101]));
    raise exception using errcode='XX000',message='FAIL: oversized aggregate query accepted';
  exception when raise_exception then if sqlerrm<>'Provide up to 100 experience IDs.' then raise; end if; end;
  begin
    perform public.save_public_experience_rating(v_id,5);
    raise exception using errcode='XX000',message='FAIL: no-completion rating accepted';
  exception when raise_exception then if sqlerrm<>'Complete this experience before contributing a public rating.' then raise; end if; end;
  begin
    perform public.save_public_experience_rating(v_draft,5);
    raise exception using errcode='XX000',message='FAIL: draft rating accepted';
  exception when raise_exception then if sqlerrm<>'Only published experiences can receive a public rating.' then raise; end if; end;
  -- Even an administrator cannot write the eventual display configuration.
  begin
    insert into public.experience_rating_display_settings(activity_id,ratings_visible) values(v_id,false);
    raise exception using errcode='XX000',message='FAIL: client can hide ratings';
  exception when insufficient_privilege then null; end;
  perform public.complete_experience(v_id);
  update public.completions set rating=1,story='Private journal one' where user_id=auth.uid() and activity_id=v_id;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select public.complete_experience('99000000-0000-4000-8000-000000000001');
update public.completions set rating=5,story='Private journal two',shared_with_followers=true
  where user_id=auth.uid() and activity_id='99000000-0000-4000-8000-000000000001';
reset role;
create temporary table public_rating_before as
select
  (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.completions x) as memories,
  (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.point_transactions x) as points,
  (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.user_badges x) as badges,
  (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.list_activities x) as ideas,
  (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.community_posts x) as posts;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001'; v_response jsonb;
 r record;
begin
  if exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count<>0) then raise exception 'FAIL: journal sharing opted in automatically'; end if;
  begin
    perform public.save_public_experience_rating(v_id,0);
    raise exception using errcode='XX000',message='FAIL: zero star score accepted';
  exception when raise_exception then if sqlerrm<>'Choose a rating from 1 to 5 stars.' then raise; end if; end;
  begin
    perform public.save_public_experience_rating(v_id,6);
    raise exception using errcode='XX000',message='FAIL: six star score accepted';
  exception when raise_exception then if sqlerrm<>'Choose a rating from 1 to 5 stars.' then raise; end if; end;
  v_response:=public.save_public_experience_rating(v_id,1);
  if v_response is distinct from jsonb_build_object('success',true,'activity_id',v_id,'rating',1) then
    raise exception 'FAIL: rating write response';
  end if;
  select * into strict r from public.experience_public_ratings where activity_id=v_id;
  perform public.save_public_experience_rating(v_id,1);
  if not exists(select 1 from public.experience_public_ratings where activity_id=v_id and rating=1 and created_at=r.created_at and updated_at=r.updated_at) then
    raise exception 'FAIL: retry changed unchanged contribution';
  end if;
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where ratings_visible and rating_count=1 and average_rating=1) then
    raise exception 'FAIL: explicit one-star rating not counted';
  end if;
  begin
    update public.experience_public_ratings set rating=5 where activity_id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct admin mutation of rating';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
begin
  if exists(select 1 from public.experience_public_ratings) then raise exception 'FAIL: other member sees raw rating'; end if;
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count=1 and average_rating=1) then raise exception 'FAIL: cross-account aggregate mismatch'; end if;
  perform public.save_public_experience_rating(v_id,5);
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count=2 and average_rating=3) then raise exception 'FAIL: private-profile explicit rating not counted'; end if;
  if (select count(*) from public.experience_public_ratings)<>1 or exists(select 1 from public.experience_public_ratings where user_id<>auth.uid()) then raise exception 'FAIL: contributor sees other raw rows'; end if;
  begin
    insert into public.experience_public_ratings(user_id,activity_id,rating) values('00000000-0000-4000-8000-000000000001',v_id,5);
    raise exception using errcode='XX000',message='FAIL: forged rating insert';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
begin
  perform public.save_public_experience_rating(v_id,3);
  if (select count(*) from public.experience_public_ratings)<>1 or not exists(
    select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count=2 and average_rating=4) then
    raise exception 'FAIL: admin rating edit double-counted or exposed peer';
  end if;
  if not exists(select 1 from public.completions where user_id=auth.uid() and activity_id=v_id and rating=1 and story='Private journal one') then
    raise exception 'FAIL: public score modified private journal';
  end if;
end;
$test$;
reset role;

-- Owner-only synthetic setting exercises future display suppression. No
-- business/administrator client setting workflow is granted in this migration.
insert into public.experience_rating_display_settings(activity_id,ratings_visible)
values('99000000-0000-4000-8000-000000000001',false);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
begin
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where not ratings_visible and rating_count is null and average_rating is null) then
    raise exception 'FAIL: hidden aggregate leaks score/count';
  end if;
  if not exists(select 1 from public.experience_public_ratings where activity_id=v_id and rating=5) then raise exception 'FAIL: hiding deleted own contribution'; end if;
  begin
    perform 1 from public.experience_rating_display_settings where activity_id=v_id;
    raise exception using errcode='XX000',message='FAIL: direct settings read';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
update public.experience_rating_display_settings set ratings_visible=true where activity_id='99000000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
begin
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where ratings_visible and rating_count=2 and average_rating=4) then
    raise exception 'FAIL: restoring visibility changed contributions';
  end if;
  perform public.save_public_experience_rating(v_id,null);
  perform public.save_public_experience_rating(v_id,null);
  if exists(select 1 from public.experience_public_ratings where activity_id=v_id)
    or not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count=1 and average_rating=3) then
    raise exception 'FAIL: withdrawal did not remove score or was not idempotent';
  end if;
  perform public.save_public_experience_rating(v_id,5);
end;
$test$;
reset role;
-- Check rating operations did not modify any pre-existing journal/reward/list
-- rows before deliberately exercising existing return/undo operations.
do $preserve$
declare b record;
begin
  select * into strict b from public_rating_before;
  if (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.completions x) is distinct from b.memories
    or (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.point_transactions x) is distinct from b.points
    or (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.user_badges x) is distinct from b.badges
    or (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.list_activities x) is distinct from b.ideas
    or (select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.community_posts x) is distinct from b.posts then
    raise exception 'FAIL: rating changed private journals, rewards, ideas or posts';
  end if;
end;
$preserve$;

-- Owner changes only the synthetic activity availability in this rollback.
update public.activities set publication_status='archived' where id='99000000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
begin
  if exists(select 1 from public.read_experience_rating_summaries(array[v_id])) then raise exception 'FAIL: archived public rating summary'; end if;
  begin
    perform public.save_public_experience_rating(v_id,4);
    raise exception using errcode='XX000',message='FAIL: archived rating changed';
  exception when raise_exception then if sqlerrm<>'Only published experiences can receive a public rating.' then raise; end if; end;
  perform public.save_public_experience_rating(v_id,null);
  if exists(select 1 from public.experience_public_ratings where activity_id=v_id) then raise exception 'FAIL: archived contribution cannot be withdrawn'; end if;
end;
$test$;
reset role;
update public.activities set publication_status='published' where id='99000000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
begin
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count=1 and average_rating=5) then raise exception 'FAIL: restore changed opted-in history'; end if;
  perform public.save_public_experience_rating(v_id,3);
  perform public.return_experience_to_list(v_id);
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count=1 and average_rating=5)
    or exists(select 1 from public.experience_public_ratings where activity_id=v_id) then raise exception 'FAIL: return to ideas kept contribution'; end if;
  perform public.complete_experience(v_id);
  if exists(select 1 from public.experience_public_ratings where activity_id=v_id) then raise exception 'FAIL: new completion silently opted in again'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_id uuid:='99000000-0000-4000-8000-000000000001';
begin
  perform public.undo_experience_completion(v_id);
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_id]) where rating_count=0 and average_rating is null)
    or exists(select 1 from public.experience_public_ratings where activity_id=v_id) then raise exception 'FAIL: undo kept contribution'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: explicit public ratings, private journal isolation, aggregate visibility, and undo/withdrawal' as result;
