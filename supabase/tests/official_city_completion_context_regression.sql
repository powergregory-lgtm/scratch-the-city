-- Disposable only. Test real completion/sharing paths without live records.
begin;
insert into auth.users(id) values
 ('84800000-0000-4000-8000-000000000001'),
 ('84800000-0000-4000-8000-000000000002'),
 ('84800000-0000-4000-8000-000000000003'),
 ('84800000-0000-4000-8000-000000000004');
insert into public.profiles(id,is_public,username) values
 ('84800000-0000-4000-8000-000000000001',true,'fixture-context-author'),
 ('84800000-0000-4000-8000-000000000002',true,'fixture-context-follower'),
 ('84800000-0000-4000-8000-000000000003',true,'fixture-context-stranger'),
 ('84800000-0000-4000-8000-000000000004',false,'fixture-context-private');
insert into public.profile_follows(follower_id,followed_id)
values('84800000-0000-4000-8000-000000000002','84800000-0000-4000-8000-000000000001');
set role anon;
do $test$
begin
  if has_table_privilege('anon','public.completion_city_list_contexts','SELECT')
    or has_table_privilege('anon','public.community_post_city_list_contexts','SELECT')
    or has_function_privilege('anon','public.capture_completion_city_list_context()','EXECUTE')
  then raise exception 'FAIL: anonymous snapshot access'; end if;
end;
$test$;
reset role;
set role authenticated;
do $test$
declare
  global_id uuid:='00000000-0000-4000-8000-000000000001';
  author uuid:='84800000-0000-4000-8000-000000000001';
  follower uuid:='84800000-0000-4000-8000-000000000002';
  stranger uuid:='84800000-0000-4000-8000-000000000003';
  private_author uuid:='84800000-0000-4000-8000-000000000004';
  country_id uuid; x uuid; a uuid; b uuid; other uuid; draft_id uuid; quest_id uuid;
  completion uuid; offgrid_completion uuid; public_post uuid; follower_post uuid; private_post uuid;
  later_post uuid; unearned_post uuid; offgrid_post uuid; quest_post uuid; story_post uuid; private_profile_post uuid;
  legacy_activity uuid; legacy_city uuid; legacy_post uuid;
  prior uuid[]; old_title text; snap jsonb; result jsonb; i int;
begin
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  -- Existing completions have no provable earned number, even if they are
  -- shared today. Use a pre-migration fixture if it is still published.
  select c.activity_id,a.city_id into legacy_activity,legacy_city
    from public.completions c join public.activities a on a.id=c.activity_id
    where c.user_id=global_id and a.publication_status='published' and a.is_official_city_list
    order by c.id limit 1;
  if found then
    insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
      values(global_id,'completed_experience',legacy_activity,legacy_city,'public','Historical completion') returning id into legacy_post;
    if exists(select 1 from public.community_post_city_list_contexts s where s.post_id=legacy_post) then
      raise exception 'FAIL: legacy completion was retroactively numbered'; end if;
  end if;
  country_id:=(public.manage_catalogue_geography('create_country','Fixture Context Country',null,null,null,null,null,'Context test')->>'id')::uuid;
  x:=(public.manage_catalogue_geography('create_city','Fixture Context City',country_id,null,null,null,null,'Context test')->>'id')::uuid;
  for i in 1..3 loop
    insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
      values(x,'Context fixture '||i,'draft','unverified',false) returning id into draft_id;
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=draft_id;
    perform public.apply_catalogue_editorial_action(draft_id,'verify',snap);
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=draft_id;
    perform public.apply_catalogue_editorial_action(draft_id,'publish',snap);
    if i=3 then other:=draft_id; continue; end if;
    select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=draft_id;
    perform public.apply_catalogue_editorial_action(draft_id,'add_official',snap);
  end loop;
  prior:=public.read_official_city_list_order(x);
  if cardinality(prior)<>2 then raise exception 'FAIL: context fixture list size'; end if;
  a:=prior[1];b:=prior[2];
  select title into old_title from public.activities where id=a;
  perform set_config('request.jwt.claim.sub',author::text,true);
  result:=public.complete_experience(a);
  completion:=(result->>'completion_id')::uuid;
  if result->>'points_earned'<>'50' or result->>'already_completed'<>'false' then
    raise exception 'FAIL: completion reward changed'; end if;
  if not exists(select 1 from public.completion_city_list_contexts s
    where s.completion_id=completion and s.activity_id=a and s.city_id=x and s.list_number=1
      and s.city_name='Fixture Context City' and s.country='Fixture Context Country' and s.activity_title=old_title)
  then raise exception 'FAIL: original completion snapshot'; end if;
  result:=public.complete_experience(a);
  if result->>'already_completed'<>'true' or result->>'points_earned'<>'0' then
    raise exception 'FAIL: duplicate completion reward changed'; end if;
  update public.completions set story='Private journal edit' where id=completion;
  begin
    update public.completions set activity_id=b where id=completion;
    raise exception using errcode='XX000',message='FAIL: completion identity changed';
  exception when raise_exception then
    if sqlerrm<>'A numbered completion cannot be reassigned to a different experience or explorer.' then raise; end if;
  end;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'completed_experience',a,x,'public','First accomplishment') returning id into public_post;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'completed_experience',a,x,'followers','Follower accomplishment') returning id into follower_post;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'completed_experience',a,x,'private','Private accomplishment') returning id into private_post;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'completed_experience',b,x,'public','No actual completion') returning id into unearned_post;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'discovery',a,x,'public','General discovery') returning id into story_post;
  result:=public.complete_experience(other);
  offgrid_completion:=(result->>'completion_id')::uuid;
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'completed_experience',other,x,'public','Off the Grid completion') returning id into offgrid_post;
  insert into public.personal_experiences(user_id,title,status,completed_at)
    values(author,'Personal side quest','completed',now()) returning id into quest_id;
  insert into public.community_posts(author_id,post_type,personal_experience_id,visibility,body)
    values(author,'completed_experience',quest_id,'public','Shared side quest') returning id into quest_post;
  if exists(select 1 from public.completion_city_list_contexts where completion_id=offgrid_completion)
    or exists(select 1 from public.community_post_city_list_contexts where post_id in (unearned_post,story_post,offgrid_post,quest_post))
  then raise exception 'FAIL: ineligible context created'; end if;
  if (select count(*) from public.community_post_city_list_contexts s
    where s.post_id in (public_post,follower_post,private_post) and s.list_number=1 and s.activity_title=old_title)<>3
  then raise exception 'FAIL: completion post copy'; end if;
  begin
    update public.community_post_city_list_contexts set list_number=99 where post_id=public_post;
    raise exception using errcode='XX000',message='FAIL: client forged post number';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.completion_city_list_contexts(completion_id,activity_id,city_id,city_name,country,activity_title,list_number)
      values(offgrid_completion,other,x,'Fake','Fake','Fake',12);
    raise exception using errcode='XX000',message='FAIL: client forged completion number';
  exception when insufficient_privilege then null; end;
  begin
    update public.community_posts set activity_id=b where id=public_post;
    raise exception using errcode='XX000',message='FAIL: post context reassigned';
  exception when raise_exception then
    if sqlerrm<>'A numbered completion post cannot be reassigned to a different experience or explorer.' then raise; end if;
  end;
  update public.community_posts set title='Edited personal caption',body='Edited post' where id=public_post;

  -- Existing parent privacy is the complete authority for both snapshot reads.
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  if exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion)
    or (select count(*) from public.community_post_city_list_contexts s where s.post_id in(public_post,follower_post,private_post))<>1
    or not exists(select 1 from public.community_post_city_list_contexts s where s.post_id=public_post)
  then raise exception 'FAIL: stranger sees private context or cannot see public context'; end if;
  perform set_config('request.jwt.claim.sub',follower::text,true);
  if exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion)
    or (select count(*) from public.community_post_city_list_contexts s where s.post_id in(public_post,follower_post,private_post))<>2
  then raise exception 'FAIL: follower visibility'; end if;
  perform set_config('request.jwt.claim.sub',author::text,true);
  update public.completions set shared_with_followers=true where id=completion;
  perform set_config('request.jwt.claim.sub',follower::text,true);
  if not exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion) then
    raise exception 'FAIL: shared memory context invisible to follower'; end if;
  perform set_config('request.jwt.claim.sub',author::text,true);
  update public.completions set shared_with_followers=false where id=completion;
  update public.community_posts set visibility='private' where id=follower_post;
  perform set_config('request.jwt.claim.sub',follower::text,true);
  if exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion)
    or exists(select 1 from public.community_post_city_list_contexts s where s.post_id=follower_post)
  then raise exception 'FAIL: privacy changes did not hide context'; end if;
  perform set_config('request.jwt.claim.sub',private_author::text,true);
  perform public.complete_experience(a);
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(private_author,'completed_experience',a,x,'public','Private profile') returning id into private_profile_post;
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  if exists(select 1 from public.community_post_city_list_contexts s where s.post_id=private_profile_post)
  then raise exception 'FAIL: private profile context leaked'; end if;
  perform set_config('request.jwt.claim.sub',global_id::text,true);
  if exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion)
    or exists(select 1 from public.community_post_city_list_contexts s where s.post_id=private_post)
  then raise exception 'FAIL: editorial admin can see private snapshots'; end if;

  -- The current official list moves the experience from #1 to #2. Correct its
  -- catalogue title too; both original text and number must remain earned facts.
  perform public.set_official_city_list_order(x,prior,array[b,a],'Context revision test');
  select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=a;
  perform public.edit_published_catalogue_activity(a,snap,jsonb_build_object(
    'title','Corrected context title','description',null,'category',null,'address',null,'website_url',null,'estimated_minutes',null),'Context title correction');
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.community_posts(author_id,post_type,activity_id,city_id,visibility,body)
    values(author,'completed_experience',a,x,'public','Shared later after reordering') returning id into later_post;
  if not exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion and s.list_number=1 and s.activity_title=old_title)
    or (select count(*) from public.community_post_city_list_contexts s where s.post_id in(public_post,later_post) and s.list_number=1 and s.activity_title=old_title)<>2
  then raise exception 'FAIL: historical number or title changed'; end if;
  perform public.return_experience_to_list(a);
  if exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion)
    or not exists(select 1 from public.community_post_city_list_contexts s where s.post_id=public_post and s.list_number=1)
  then raise exception 'FAIL: returned completion snapshot or independent post history'; end if;
  result:=public.complete_experience(a);
  completion:=(result->>'completion_id')::uuid;
  if not exists(select 1 from public.completion_city_list_contexts s where s.completion_id=completion and s.list_number=2 and s.activity_title='Corrected context title')
    or not exists(select 1 from public.community_post_city_list_contexts s where s.post_id=public_post and s.list_number=1 and s.activity_title=old_title)
  then raise exception 'FAIL: new completion did not capture new number or old post changed'; end if;
  delete from public.community_posts where id=later_post;
  if exists(select 1 from public.community_post_city_list_contexts s where s.post_id=later_post) then
    raise exception 'FAIL: deleted post context retained'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: earned city list numbers, historical title and ordering, post copying, undo, privacy and tamper resistance';
