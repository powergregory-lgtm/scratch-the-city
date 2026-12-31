-- Synthetic disposable regression only. The runner seeds two completed test
-- experiences/users before applying the migration. All assertions roll back.
begin;
do $fixture$
begin
  if exists(select 1 from public.experience_public_reviews)
    or exists(select 1 from public.experience_review_reports)
    or exists(select 1 from public.experience_review_moderation_holds)
    or exists(select 1 from public.experience_review_moderation_audit) then raise exception 'FAIL: reviews backfilled'; end if;
  if not exists(select 1 from public.experience_public_ratings where activity_id='99100000-0000-4000-8000-000000000001'
    and user_id='00000000-0000-4000-8000-000000000001' and rating=1) then raise exception 'FAIL: seeded numeric rating missing'; end if;
end;
$fixture$;
create temp table review_before as select
  (select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.completions r) memories,
  (select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.point_transactions r) points,
  (select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.user_badges r) badges,
  (select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.community_posts r) posts;
update public.profiles set is_public=false where id='00000000-0000-4000-8000-000000000002';

set role anon;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.read_public_experience_reviews('99100000-0000-4000-8000-000000000001');
    raise exception using errcode='XX000',message='FAIL: anon public review read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_public_experience_review('99100000-0000-4000-8000-000000000001','anonymous');
    raise exception using errcode='XX000',message='FAIL: anon review write';
  exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $test$
begin
  begin
    perform public.read_public_experience_reviews('99100000-0000-4000-8000-000000000001');
    raise exception using errcode='XX000',message='FAIL: no-session public review read';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001'; t text;
begin
  foreach t in array array['public.experience_public_reviews','public.experience_review_reports',
    'public.experience_review_moderation_holds','public.experience_review_moderation_audit'] loop
    begin
      execute format('select 1 from %s',t);
      raise exception using errcode='XX000',message='FAIL: direct review table read';
    exception when insufficient_privilege then null; end;
    if has_any_column_privilege(current_user,t,'INSERT,UPDATE') or has_table_privilege(current_user,t,'DELETE,TRUNCATE') then
      raise exception 'FAIL: direct review mutations allowed';
    end if;
  end loop;
  if exists(select 1 from public.read_public_experience_reviews(v_activity)) then raise exception 'FAIL: private memories or ratings became reviews'; end if;
  begin
    perform public.save_public_experience_review(v_activity,'Not opted in to a score');
    raise exception using errcode='XX000',message='FAIL: review without opted-in rating';
  exception when raise_exception then if sqlerrm<>'Contribute a public rating before writing a review.' then raise; end if; end;
  begin
    perform public.read_experience_review_moderation_queue();
    raise exception using errcode='XX000',message='FAIL: member can read moderator queue';
  exception when insufficient_privilege then null; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001'; v_result jsonb; v_id uuid;
begin
  begin
    perform public.save_public_experience_review(v_activity,E'\t\n');
    raise exception using errcode='XX000',message='FAIL: whitespace-only review';
  exception when raise_exception then if sqlerrm<>'Write a review between 1 and 2,000 characters.' then raise; end if; end;
  begin
    perform public.save_public_experience_review(v_activity,repeat('a',2001));
    raise exception using errcode='XX000',message='FAIL: oversized review';
  exception when raise_exception then if sqlerrm<>'Write a review between 1 and 2,000 characters.' then raise; end if; end;
  begin
    perform public.save_public_experience_review('99100000-0000-4000-8000-000000000002','Draft experience');
    raise exception using errcode='XX000',message='FAIL: draft review';
  exception when raise_exception then if sqlerrm<>'Written reviews are not available for this experience.' then raise; end if; end;
  v_result:=public.save_public_experience_review(v_activity,'  My separate written review  ');
  v_id:=(v_result->>'review_id')::uuid;
  if v_id is null or (public.read_my_experience_review(v_activity)->>'review_text')<>'My separate written review' then raise exception 'FAIL: trimmed own review'; end if;
  if not exists(select 1 from public.read_public_experience_reviews(v_activity) where review_id=v_id and rating=1 and is_mine) then raise exception 'FAIL: own public review'; end if;
  begin
    perform public.report_experience_review(v_id,'abuse');
    raise exception using errcode='XX000',message='FAIL: self report';
  exception when raise_exception then if sqlerrm<>'This review is not available to report.' then raise; end if; end;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001'; v_row record; v_first record; v_second record;
begin
  if public.read_my_experience_review(v_activity)->>'review_id' is not null then raise exception 'FAIL: member can read peer text as own'; end if;
  select * into strict v_row from public.read_public_experience_reviews(v_activity);
  if v_row.review_text<>'My separate written review' or v_row.rating<>1 or v_row.is_mine or
    (to_jsonb(v_row)-array['review_id','review_text','rating','created_at','updated_at','is_mine'])<>'{}'::jsonb
    then raise exception 'FAIL: peer review payload/identity boundary'; end if;
  perform public.save_public_experience_rating(v_activity,5);
  perform public.save_public_experience_review(v_activity,'Separate text from a private profile');
  select * into strict v_first from public.read_public_experience_reviews(v_activity,1);
  select * into strict v_second from public.read_public_experience_reviews(v_activity,1,v_first.created_at,v_first.review_id);
  if v_first.review_id=v_second.review_id or exists(select 1 from public.read_public_experience_reviews(v_activity,1,v_second.created_at,v_second.review_id))
    then raise exception 'FAIL: keyset review pagination'; end if;
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_activity]) where rating_count=2 and average_rating=3)
    then raise exception 'FAIL: numeric rating aggregate'; end if;
  begin
    perform public.moderate_experience_review(v_row.review_id,v_row.updated_at,'hide','Unauthorized');
    raise exception using errcode='XX000',message='FAIL: ordinary member moderates review';
  exception when insufficient_privilege then null; end;
end;
$test$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001'; v_row record;
begin
  select * into strict v_row from public.read_public_experience_reviews(v_activity) where not is_mine;
  perform public.report_experience_review(v_row.review_id,'spam');
  perform public.report_experience_review(v_row.review_id,'abuse');
  if not exists(select 1 from public.read_experience_review_moderation_queue() where review_id=v_row.review_id and open_report_count=1 and report_categories='{"spam":1}'::jsonb)
    then raise exception 'FAIL: duplicate report or queue shape'; end if;
  if (select count(*) from public.read_public_experience_reviews(v_activity))<>2 then raise exception 'FAIL: report auto hides text'; end if;
end;
$test$;
-- Editing after a report does not erase the report or permit a stale action.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select public.save_public_experience_review('99100000-0000-4000-8000-000000000001','Edited separate text');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001'; v_row record;
begin
  select * into strict v_row from public.read_public_experience_reviews(v_activity) where not is_mine;
  if v_row.review_text<>'Edited separate text' or v_row.updated_at=v_row.created_at then raise exception 'FAIL: review edit'; end if;
  begin
    perform public.moderate_experience_review(v_row.review_id,v_row.created_at,'hide','Stale edit');
    raise exception using errcode='XX000',message='FAIL: stale moderation accepted';
  exception when raise_exception then if sqlerrm<>'This review changed. Refresh before moderating.' then raise; end if; end;
  perform public.moderate_experience_review(v_row.review_id,v_row.updated_at,'hide','Synthetic abuse moderation');
  if exists(select 1 from public.read_public_experience_reviews(v_activity) where review_id=v_row.review_id)
    or not exists(select 1 from public.read_experience_rating_summaries(array[v_activity]) where rating_count=2 and average_rating=3)
    or not exists(select 1 from public.read_experience_review_moderation_queue() where review_id=v_row.review_id and moderation_hidden and open_report_count=0)
    then raise exception 'FAIL: text moderation changed aggregate or failed to hide'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001';
begin
  if public.read_my_experience_review(v_activity)->>'review_text'<>'Edited separate text'
    or public.read_my_experience_review(v_activity)->>'moderation_hidden'<>'true'
    then raise exception 'FAIL: hidden own review unavailable'; end if;
  perform public.save_public_experience_review(v_activity,null);
  if not exists(select 1 from public.read_experience_rating_summaries(array[v_activity]) where rating_count=2) then raise exception 'FAIL: text withdrawal also removed numeric score'; end if;
  perform public.save_public_experience_rating(v_activity,null);
  if public.read_my_experience_review(v_activity)->>'review_id' is not null
    or public.read_my_experience_review(v_activity)->>'moderation_hidden'<>'true' then raise exception 'FAIL: moderation hold lost on withdrawal'; end if;
  perform public.save_public_experience_rating(v_activity,5);
  if public.read_my_experience_review(v_activity)->>'review_id' is not null then raise exception 'FAIL: rating recreated text'; end if;
  perform public.save_public_experience_review(v_activity,'Reposted text stays hidden');
  if exists(select 1 from public.read_public_experience_reviews(v_activity) where is_mine) then raise exception 'FAIL: delete/repost evaded moderation'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001'; v_row record;
begin
  select * into strict v_row from public.read_experience_review_moderation_queue() where activity_id=v_activity and moderation_hidden;
  perform public.moderate_experience_review(v_row.review_id,v_row.updated_at,'restore','Synthetic restore following review');
  if (select count(*) from public.read_public_experience_reviews(v_activity))<>2 then raise exception 'FAIL: restore not visible'; end if;
  perform public.report_experience_review(v_row.review_id,'other');
  perform public.moderate_experience_review(v_row.review_id,v_row.updated_at,'dismiss_reports','Synthetic report not upheld');
  if exists(select 1 from public.read_experience_review_moderation_queue() where review_id=v_row.review_id) then raise exception 'FAIL: resolved report remained open'; end if;
end;
$test$;
reset role;
do $test$
begin
  if (select count(*) from public.experience_review_moderation_audit)<>3
    or exists(select 1 from public.experience_review_moderation_holds) then raise exception 'FAIL: moderation audit or restore'; end if;
  if not exists(select 1 from review_before b where
    b.memories=(select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.completions r)
    and b.points=(select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.point_transactions r)
    and b.badges=(select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.user_badges r)
    and b.posts=(select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.community_posts r))
    then raise exception 'FAIL: review/report/moderation modified private memories, points, badges or posts'; end if;
end;
$test$;

insert into public.experience_rating_display_settings(activity_id,ratings_visible) values('99100000-0000-4000-8000-000000000001',false);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001';
begin
  if exists(select 1 from public.read_public_experience_reviews(v_activity))
    or not exists(select 1 from public.read_experience_rating_summaries(array[v_activity]) where not ratings_visible and rating_count is null and average_rating is null)
    or public.read_my_experience_review(v_activity)->>'review_id' is null then raise exception 'FAIL: hidden whole display or owner access'; end if;
  begin
    perform public.save_public_experience_review(v_activity,'Hidden display edit');
    raise exception using errcode='XX000',message='FAIL: review writes while hidden';
  exception when raise_exception then if sqlerrm<>'Written reviews are not available for this experience.' then raise; end if; end;
  perform public.save_public_experience_review(v_activity,null);
end;
$test$;
reset role;
delete from public.experience_rating_display_settings where activity_id='99100000-0000-4000-8000-000000000001';
update public.activities set publication_status='archived' where id='99100000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $test$
declare v_activity uuid:='99100000-0000-4000-8000-000000000001';
begin
  if exists(select 1 from public.read_public_experience_reviews(v_activity)) or public.read_my_experience_review(v_activity)->>'review_id' is null
    then raise exception 'FAIL: archived review visibility'; end if;
  perform public.save_public_experience_review(v_activity,null);
end;
$test$;
reset role;
update public.activities set publication_status='published' where id='99100000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select public.save_public_experience_review('99100000-0000-4000-8000-000000000001','Return to ideas removes this');
select public.return_experience_to_list('99100000-0000-4000-8000-000000000001');
do $test$
begin
 if public.read_my_experience_review('99100000-0000-4000-8000-000000000001')->>'review_id' is not null then raise exception 'FAIL: return to ideas retained review'; end if;
end;
$test$;
select public.complete_experience('99100000-0000-4000-8000-000000000001');
do $test$
begin
 if public.read_my_experience_review('99100000-0000-4000-8000-000000000001')->>'review_id' is not null then raise exception 'FAIL: re-completion recreated review'; end if;
end;
$test$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select public.save_public_experience_review('99100000-0000-4000-8000-000000000001','Undo removes this');
select public.undo_experience_completion('99100000-0000-4000-8000-000000000001');
do $test$
begin
 if public.read_my_experience_review('99100000-0000-4000-8000-000000000001')->>'review_id' is not null
   or exists(select 1 from public.read_public_experience_reviews('99100000-0000-4000-8000-000000000001'))
   then raise exception 'FAIL: undo retained review'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: written review consent, private journal isolation, pagination, reporting, audited text moderation, visibility and cascade withdrawal' as result;
