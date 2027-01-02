-- Disposable fixture only. Roll back all synthetic users, editorial changes,
-- rewards, completions and posts, including the revision exercised below.
begin;
insert into auth.users(id) values
 ('84900000-0000-4000-8000-000000000001'),
 ('84900000-0000-4000-8000-000000000002'),
 ('84900000-0000-4000-8000-000000000003'),
 ('84900000-0000-4000-8000-000000000004');
insert into public.profiles(id,is_public,username) values
 ('84900000-0000-4000-8000-000000000001',true,'fixture-collection-author'),
 ('84900000-0000-4000-8000-000000000002',true,'fixture-collection-follower'),
 ('84900000-0000-4000-8000-000000000003',true,'fixture-collection-stranger'),
 ('84900000-0000-4000-8000-000000000004',false,'fixture-collection-private');
insert into public.profile_follows(follower_id,followed_id)
values('84900000-0000-4000-8000-000000000002','84900000-0000-4000-8000-000000000001');
set role authenticated;
do $test$
declare
  global_id uuid:='00000000-0000-4000-8000-000000000001';
  author uuid:='84900000-0000-4000-8000-000000000001';
  follower uuid:='84900000-0000-4000-8000-000000000002';
  stranger uuid:='84900000-0000-4000-8000-000000000003';
  private_author uuid:='84900000-0000-4000-8000-000000000004';
  country_id uuid; x uuid; a uuid; b uuid; c uuid; d uuid; draft_id uuid;
  first_list uuid; second_list uuid; draft_list uuid; archived_list uuid; list_id uuid;
  completion uuid; collection_only uuid; city_only uuid; offgrid uuid; again uuid;
  default_post uuid; city_post uuid; alternate_post uuid; follower_post uuid; private_post uuid;
  offgrid_post uuid; city_only_post uuid; collection_only_post uuid; overlapping_city_default uuid; legacy_path_post uuid; later_post uuid; private_profile_post uuid;
  unearned_post uuid; story_post uuid; quest_id uuid; quest_post uuid;
  result jsonb; snap jsonb; proposed uuid[]; prior_count int; prior_points int; i int;
begin
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  country_id:=(public.manage_catalogue_geography('create_country','Fixture Collection Context Country',null,null,null,null,null,'Collection context test')->>'id')::uuid;
  x:=(public.manage_catalogue_geography('create_city','Fixture Collection Context City',country_id,null,null,null,null,'Collection context test')->>'id')::uuid;
  for i in 1..4 loop
    insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
      values(x,'Collection context fixture '||i,'draft','unverified',false) returning id into draft_id;
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=draft_id;
    perform public.apply_catalogue_editorial_action(draft_id,'verify',snap);
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=draft_id;
    perform public.apply_catalogue_editorial_action(draft_id,'publish',snap);
    if i in (1,3) then
      select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=draft_id;
      perform public.apply_catalogue_editorial_action(draft_id,'add_official',snap);
    end if;
    case i when 1 then a:=draft_id; when 2 then b:=draft_id; when 3 then c:=draft_id; else d:=draft_id; end case;
  end loop;
  proposed:=public.read_official_city_list_order(x);
  if proposed is distinct from array[a,c] then
    perform public.set_official_city_list_order(x,proposed,array[a,c],'Order context fixture');
  end if;
  -- Two published lists overlap. The draft and archived list must not count.
  first_list:=(public.save_catalogue_collection_draft(null,null,'Fixture Context Alpha',null,null,array[a,b])->'snapshot'->'collection'->>'id')::uuid;
  second_list:=(public.save_catalogue_collection_draft(null,null,'Fixture Context Beta',null,null,array[b,a])->'snapshot'->'collection'->>'id')::uuid;
  draft_list:=(public.save_catalogue_collection_draft(null,null,'Fixture Context Draft',null,null,array[a])->'snapshot'->'collection'->>'id')::uuid;
  archived_list:=(public.save_catalogue_collection_draft(null,null,'Fixture Context Archived',null,null,array[a])->'snapshot'->'collection'->>'id')::uuid;
  foreach list_id in array array[first_list,second_list,archived_list] loop
    perform public.apply_catalogue_collection_editorial_action(list_id,'verify',public.read_catalogue_collection_editorial_review(list_id));
    perform public.apply_catalogue_collection_editorial_action(list_id,'publish',public.read_catalogue_collection_editorial_review(list_id));
  end loop;
  perform public.manage_catalogue_collection(archived_list,'archive',public.read_catalogue_collection_management_review(archived_list),null,'Archive context fixture');
  perform set_config('request.jwt.claim.sub',author::text,true);
  result:=public.complete_experience_with_list_context(a,second_list);
  completion:=(result->>'completion_id')::uuid;
  if result->>'points_earned' is distinct from '50' or result->>'already_completed' is distinct from 'false'
    or (select count(*) from public.completion_collection_list_contexts s where s.completion_id=completion)<>2
    or not exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=completion
      and s.collection_id=first_list and s.list_number=1 and s.revision_number=1 and not s.is_preferred)
    or not exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=completion
      and s.collection_id=second_list and s.list_number=2 and s.revision_number=1 and s.is_preferred
      and s.collection_title='Fixture Context Beta' and s.activity_title='Collection context fixture 1')
    or not exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion and s.list_number=1)
  then raise exception 'FAIL: overlapping list capture or preferred context'; end if;
  result:=public.complete_experience_with_list_context(a,first_list);
  if result->>'already_completed' is distinct from 'true' or result->>'points_earned' is distinct from '0'
    or (select count(*) from public.point_transactions p where p.user_id=author and p.source_id=completion and p.reason='activity_completed')<>1
    or not exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=completion and s.collection_id=second_list and s.is_preferred)
  then raise exception 'FAIL: a retry changed rewards or earned source'; end if;
  select count(*) into prior_points from public.point_transactions p where p.user_id=author;
  begin
    perform public.complete_experience_with_list_context(b,draft_list);
    raise exception using errcode='XX000',message='FAIL: invalid source accepted';
  exception when raise_exception then
    if sqlerrm<>'This collection checklist changed. Refresh it before completing this experience.' then raise; end if;
  end;
  if exists(select 1 from public.completions q where q.user_id=author and q.activity_id=b)
    or (select count(*) from public.point_transactions p where p.user_id=author)<>prior_points
  then raise exception 'FAIL: rejected source left completion or reward'; end if;
  -- Existing completion code remains valid, including for city-only/off-grid.
  result:=public.complete_experience(b); collection_only:=(result->>'completion_id')::uuid;
  result:=public.complete_experience(c); city_only:=(result->>'completion_id')::uuid;
  result:=public.complete_experience(d); offgrid:=(result->>'completion_id')::uuid;
  if (select count(*) from public.completion_collection_list_contexts s where s.completion_id=collection_only)<>2
    or exists(select 1 from public.completion_city_list_contexts s where s.completion_id=collection_only)
    or exists(select 1 from public.completion_collection_list_contexts s where s.completion_id in(city_only,offgrid))
    or exists(select 1 from public.completion_city_list_contexts s where s.completion_id=offgrid)
  then raise exception 'FAIL: collection-only, city-only or off-grid context'; end if;
  default_post:=public.publish_earned_completion_post(a,'Default source','public',null,'default',null);
  city_post:=public.publish_earned_completion_post(a,'City choice','public',null,'city',null);
  alternate_post:=public.publish_earned_completion_post(a,'Alternative collection','public',author::text||'/fixture.jpg','collection',first_list);
  follower_post:=public.publish_earned_completion_post(a,'Followers','followers',null,'collection',first_list);
  private_post:=public.publish_earned_completion_post(a,'Private','private',null,'collection',second_list);
  city_only_post:=public.publish_earned_completion_post(c,'City only','public',null,'default',null);
  offgrid_post:=public.publish_earned_completion_post(d,'No number','public',null,'default',null);
  collection_only_post:=public.publish_earned_completion_post(b,'Collection-only default','public',null,'default',null);
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'completed_experience',a,x,'public','Existing share path') returning id into legacy_path_post;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'discovery',a,x,'public','General discovery') returning id into story_post;
  insert into public.personal_experiences(user_id,title,status,completed_at)
    values(author,'Collection test side quest','completed',now()) returning id into quest_id;
  insert into public.community_posts(author_id,post_type,personal_experience_id,visibility,body)
    values(author,'completed_experience',quest_id,'public','Shared personal goal') returning id into quest_post;
  if (select count(*) from public.community_post_collection_list_contexts s
    where s.post_id in(default_post,private_post,legacy_path_post) and s.collection_id=second_list and s.list_number=2)<>3
    or (select count(*) from public.community_post_collection_list_contexts s
    where s.post_id in(alternate_post,follower_post) and s.collection_id=first_list and s.list_number=1)<>2
    or (select count(*) from public.community_post_city_list_contexts s where s.post_id in(city_post,city_only_post))<>2
    or exists(select 1 from public.community_post_city_list_contexts s where s.post_id in(default_post,private_post,legacy_path_post,alternate_post,follower_post,offgrid_post,quest_post,story_post))
    or exists(select 1 from public.community_post_collection_list_contexts s where s.post_id in(city_post,city_only_post,offgrid_post,quest_post,story_post))
    or not exists(select 1 from public.community_post_collection_list_contexts s where s.post_id=collection_only_post and s.collection_id=first_list and s.list_number=2)
    or exists(select 1 from public.community_post_city_list_contexts s where s.post_id=collection_only_post)
  then raise exception 'FAIL: sharing did not select exactly one earned number'; end if;
  select count(*) into prior_count from public.community_posts p where p.author_id=author;
  begin
    perform public.publish_earned_completion_post(a,'Forged collection','public',null,'collection',draft_list);
    raise exception using errcode='XX000',message='FAIL: unearned post context accepted';
  exception when raise_exception then
    if sqlerrm<>'That collection number was not earned on this completion.' then raise; end if;
  end;
  begin
    perform public.publish_earned_completion_post(b,'Forged city','public',null,'city',null);
    raise exception using errcode='XX000',message='FAIL: unearned city context accepted';
  exception when raise_exception then
    if sqlerrm<>'That city number was not earned on this completion.' then raise; end if;
  end;
  begin
    perform public.publish_earned_completion_post(a,'Other photo','public',stranger::text||'/fixture.jpg','default',null);
    raise exception using errcode='XX000',message='FAIL: another user photo accepted';
  exception when raise_exception then
    if sqlerrm<>'Choose a photo from your own uploads.' then raise; end if;
  end;
  if (select count(*) from public.community_posts p where p.author_id=author)<>prior_count then
    raise exception 'FAIL: rejected share left a post'; end if;
  begin
    update public.community_post_collection_list_contexts set list_number=99 where post_id=default_post;
    raise exception using errcode='XX000',message='FAIL: client edited post number';
  exception when insufficient_privilege then null; end;
  begin
    update public.completion_collection_list_contexts set is_preferred=false where completion_id=completion;
    raise exception using errcode='XX000',message='FAIL: client edited memory preference';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_earned_post_list_context(default_post,completion,'city',null);
    raise exception using errcode='XX000',message='FAIL: internal helper accessible';
  exception when insufficient_privilege then null; end;
  begin
    update public.completions set activity_id=a where id=collection_only;
    raise exception using errcode='XX000',message='FAIL: collection-only completion reassigned';
  exception when raise_exception then
    if sqlerrm<>'A numbered completion cannot be reassigned to a different experience or explorer.' then raise; end if;
  end;
  begin
    update public.community_posts set activity_id=b where id=default_post;
    raise exception using errcode='XX000',message='FAIL: collection post reassigned';
  exception when raise_exception then
    if sqlerrm<>'A numbered completion post cannot be reassigned to a different experience or explorer.' then raise; end if;
  end;
  update public.community_posts set body='Edited story' where id=default_post;
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  if exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=completion)
    or (select count(*) from public.community_post_collection_list_contexts s where s.post_id in(default_post,follower_post,private_post))<>1
  then raise exception 'FAIL: stranger privacy'; end if;
  begin
    perform public.publish_earned_completion_post(a,'Not completed','public',null,'collection',first_list);
    raise exception using errcode='XX000',message='FAIL: another explorer completion accepted';
  exception when raise_exception then
    if sqlerrm<>'Complete this experience before sharing its accomplishment.' then raise; end if;
  end;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(stranger,'completed_experience',a,x,'public','No completion') returning id into unearned_post;
  if exists(select 1 from public.community_post_collection_list_contexts s where s.post_id=unearned_post)
    or exists(select 1 from public.community_post_city_list_contexts s where s.post_id=unearned_post)
  then raise exception 'FAIL: direct unearned post received a number'; end if;
  perform set_config('request.jwt.claim.sub',follower::text,true);
  if exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=completion)
    or (select count(*) from public.community_post_collection_list_contexts s where s.post_id in(default_post,follower_post,private_post))<>2
  then raise exception 'FAIL: follower privacy'; end if;
  -- An overlapping experience completed without a collection source defaults to its city.
  perform public.complete_experience(a);
  overlapping_city_default:=public.publish_earned_completion_post(a,'City default','public',null,'default',null);
  if not exists(select 1 from public.community_post_city_list_contexts s where s.post_id=overlapping_city_default and s.list_number=1)
    or exists(select 1 from public.community_post_collection_list_contexts s where s.post_id=overlapping_city_default)
  then raise exception 'FAIL: city default for overlapping experience'; end if;
  perform set_config('request.jwt.claim.sub',private_author::text,true);
  perform public.complete_experience_with_list_context(a,first_list);
  private_profile_post:=public.publish_earned_completion_post(a,'Private profile','public',null,'default',null);
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  if exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=completion)
    or exists(select 1 from public.community_post_collection_list_contexts s where s.post_id in(private_post,private_profile_post))
  then raise exception 'FAIL: administrator sees private collection context'; end if;
  proposed:=array[a,b];
  perform public.revise_published_catalogue_collection(second_list,public.read_catalogue_collection_revision_review(second_list,proposed),proposed,'Reorder collection context fixture');
  perform set_config('request.jwt.claim.sub',author::text,true);
  later_post:=public.publish_earned_completion_post(a,'Shared later','public',null,'default',null);
  if (select count(*) from public.community_post_collection_list_contexts s
      where s.post_id in(default_post,later_post) and s.collection_id=second_list and s.list_number=2 and s.revision_number=1)<>2
  then raise exception 'FAIL: historic collection number changed'; end if;
  perform public.return_experience_to_list(a);
  if exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=completion)
    or not exists(select 1 from public.community_post_collection_list_contexts s where s.post_id=default_post and s.list_number=2)
  then raise exception 'FAIL: undo erased shared history or retained completed context'; end if;
  result:=public.complete_experience_with_list_context(a,second_list); again:=(result->>'completion_id')::uuid;
  if not exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=again
      and s.collection_id=second_list and s.list_number=1 and s.revision_number=2 and s.is_preferred)
    or not exists(select 1 from public.community_post_collection_list_contexts s where s.post_id=default_post and s.list_number=2 and s.revision_number=1)
  then raise exception 'FAIL: new completion or historic post after revision'; end if;
  delete from public.community_posts where id=later_post;
  if exists(select 1 from public.community_post_collection_list_contexts s where s.post_id=later_post)
  then raise exception 'FAIL: deleted post context retained'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: overlapping earned list numbers, source preference, share choices, historical revisions, one reward, undo and privacy';
