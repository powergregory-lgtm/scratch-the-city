-- Disposable database only. Every new fixture record is rolled back.
begin;
do $baseline$
begin
  if exists(select 1 from public.direct_message_catalogue_shares) then
    raise exception 'FAIL: migration assigned a catalogue reference to an existing message';
  end if;
end;
$baseline$;
insert into auth.users(id) values
 ('84910000-0000-4000-8000-000000000001'),
 ('84910000-0000-4000-8000-000000000002'),
 ('84910000-0000-4000-8000-000000000003'),
 ('84910000-0000-4000-8000-000000000004');
insert into public.profiles(id,is_public,username) values
 ('84910000-0000-4000-8000-000000000001',true,'fixture-share-sender'),
 ('84910000-0000-4000-8000-000000000002',true,'fixture-share-recipient'),
 ('84910000-0000-4000-8000-000000000003',true,'fixture-share-stranger'),
 ('84910000-0000-4000-8000-000000000004',false,'fixture-share-private');

set role authenticated;
do $test$
declare
  admin_id uuid:='00000000-0000-4000-8000-000000000001';
  sender uuid:='84910000-0000-4000-8000-000000000001';
  recipient uuid:='84910000-0000-4000-8000-000000000002';
  stranger uuid:='84910000-0000-4000-8000-000000000003';
  private_peer uuid:='84910000-0000-4000-8000-000000000004';
  missing uuid:='84910000-0000-4000-8000-000000009999';
  country_id uuid; city uuid; experience uuid; later_archived uuid; draft uuid; x uuid;
  collection uuid; draft_collection uuid; private_goal uuid;
  conversation uuid; m1 uuid; m2 uuid; m3 uuid; m4 uuid; normal uuid;
  previous_messages int; previous_conversations int; result jsonb; snap jsonb; candidate record; i int;
begin
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  country_id:=(public.manage_catalogue_geography('create_country','Fixture Share Country',null,null,null,null,null,'Private share test')->>'id')::uuid;
  city:=(public.manage_catalogue_geography('create_city','Fixture Share City',country_id,null,null,null,null,'Private share test')->>'id')::uuid;
  for i in 1..3 loop
    insert into public.activities(city_id,title,publication_status,verification_status,is_official_city_list)
      values(city,'Private share fixture '||i,'draft','unverified',false) returning id into x;
    if i<3 then
      select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=x;
      perform public.apply_catalogue_editorial_action(x,'verify',snap);
      select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=x;
      perform public.apply_catalogue_editorial_action(x,'publish',snap);
    end if;
    case i when 1 then experience:=x; when 2 then later_archived:=x; else draft:=x; end case;
  end loop;
  collection:=(public.save_catalogue_collection_draft(null,null,'Fixture Share Collection',null,null,array[experience])->'snapshot'->'collection'->>'id')::uuid;
  draft_collection:=(public.save_catalogue_collection_draft(null,null,'Fixture Share Draft',null,null,array[experience])->'snapshot'->'collection'->>'id')::uuid;
  perform public.apply_catalogue_collection_editorial_action(collection,'verify',public.read_catalogue_collection_editorial_review(collection));
  perform public.apply_catalogue_collection_editorial_action(collection,'publish',public.read_catalogue_collection_editorial_review(collection));

  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.send_catalogue_share(recipient,'city',city,null);
    raise exception using errcode='XX000',message='FAIL: signed-out share was accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',sender::text,true);
  insert into public.personal_experiences(user_id,title) values(sender,'Private personal goal') returning id into private_goal;
  select count(*) into previous_messages from public.messages;
  select count(*) into previous_conversations from public.conversations;
  for candidate in select * from (values
    ('experience',draft),('experience',private_goal),('experience',missing),
    ('collection',draft_collection),('collection',missing),('city',missing),
    ('personal_experience',private_goal),('city',null::uuid),(null::text,city)
  ) as v(kind,id) loop
    begin
      perform public.send_catalogue_share(recipient,candidate.kind,candidate.id,null);
      raise exception using errcode='XX000',message='FAIL: nonpublic or invalid share was accepted';
    exception when invalid_parameter_value then
      if sqlerrm<>'This catalogue entry is not available to share.' then raise; end if;
    end;
  end loop;
  begin
    perform public.send_catalogue_share(recipient,'city',city,repeat('x',4001));
    raise exception using errcode='XX000',message='FAIL: oversized note was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.send_catalogue_share(private_peer,'city',city,null);
    raise exception using errcode='XX000',message='FAIL: private recipient was accepted';
  exception when raise_exception then
    if sqlerrm<>'This explorer is not available for messaging.' then raise; end if;
  end;
  begin
    perform public.send_catalogue_share(sender,'city',city,null);
    raise exception using errcode='XX000',message='FAIL: self-share was accepted';
  exception when raise_exception then
    if sqlerrm<>'Choose another explorer to message.' then raise; end if;
  end;
  if (select count(*) from public.messages)<>previous_messages or (select count(*) from public.conversations)<>previous_conversations
  then raise exception 'FAIL: rejected share created a message or conversation'; end if;

  result:=public.send_catalogue_share(recipient,'experience',experience,'  Let us try this!  ');
  conversation:=(result->>'conversation_id')::uuid; m1:=(result->>'message_id')::uuid;
  result:=public.send_catalogue_share(recipient,'city',city,null); m2:=(result->>'message_id')::uuid;
  if (result->>'conversation_id')::uuid<>conversation then raise exception 'FAIL: duplicate conversation'; end if;
  result:=public.send_catalogue_share(recipient,'collection',collection,'  '); m3:=(result->>'message_id')::uuid;
  result:=public.send_catalogue_share(recipient,'experience',later_archived,'One more idea'); m4:=(result->>'message_id')::uuid;
  insert into public.messages(conversation_id,sender_id,body) values(conversation,sender,'Ordinary message') returning id into normal;
  if (select count(*) from public.messages where conversation_id=conversation)<>5
    or (select count(*) from public.direct_message_catalogue_shares s where s.message_id in (m1,m2,m3,m4))<>4
    or not exists(select 1 from public.direct_message_catalogue_shares where message_id=m1 and target_kind='experience' and target_id=experience)
    or not exists(select 1 from public.direct_message_catalogue_shares where message_id=m2 and target_kind='city' and target_id=city)
    or not exists(select 1 from public.direct_message_catalogue_shares where message_id=m3 and target_kind='collection' and target_id=collection)
    or exists(select 1 from public.direct_message_catalogue_shares where message_id=normal)
    or not exists(select 1 from public.messages where id=m1 and sender_id=sender and body='Let us try this!' and read_at is null)
    or not exists(select 1 from public.messages where id=m2 and body='Shared a city.')
    or not exists(select 1 from public.messages where id=m3 and body='Shared a collection.')
  then raise exception 'FAIL: atomic reference, sender, optional note or ordinary messaging'; end if;

  -- Ordinary client inserts cannot manufacture a catalogue attachment.
  begin
    insert into public.direct_message_catalogue_shares(message_id,target_kind,target_id) values(normal,'experience',draft);
    raise exception using errcode='XX000',message='FAIL: direct attachment insert was accepted';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',recipient::text,true);
  if (select count(*) from public.direct_message_catalogue_shares where message_id in (m1,m2,m3,m4))<>4
    or (select count(*) from public.messages where conversation_id=conversation)<>5
  then raise exception 'FAIL: recipient cannot read messages and references'; end if;
  update public.messages set read_at=now() where id in (m1,m2,m3,m4,normal);
  if (select count(*) from public.messages where conversation_id=conversation and read_at is not null)<>5
  then raise exception 'FAIL: existing read receipts broken'; end if;
  begin
    update public.direct_message_catalogue_shares set target_id=private_goal where message_id=m1;
    raise exception using errcode='XX000',message='FAIL: recipient can rewrite attachment';
  exception when insufficient_privilege then null; end;
  begin
    update public.messages set body='Tampered note' where id=m1;
    raise exception using errcode='XX000',message='FAIL: recipient can rewrite shared message';
  exception when insufficient_privilege then null; when raise_exception then
    if sqlerrm<>'A shared catalogue message cannot be rewritten.' then raise; end if;
  end;
  if exists(select 1 from public.completions where user_id in (sender,recipient))
    or exists(select 1 from public.user_saved_cities where user_id in (sender,recipient))
    or exists(select 1 from public.user_saved_collections where user_id in (sender,recipient))
    or exists(select 1 from public.point_transactions where user_id in (sender,recipient))
  then raise exception 'FAIL: sharing created progress, saves or rewards'; end if;

  insert into public.messages(conversation_id,sender_id,body) values(conversation,recipient,'Ordinary reply');
  if not exists(select 1 from public.messages where conversation_id=conversation and sender_id=recipient and body='Ordinary reply')
  then raise exception 'FAIL: recipient could not reply'; end if;

  perform set_config('request.jwt.claim.sub',stranger::text,true);
  if exists(select 1 from public.messages where conversation_id=conversation)
    or exists(select 1 from public.direct_message_catalogue_shares where message_id in (m1,m2,m3,m4))
    or exists(select 1 from public.conversations where id=conversation)
  then raise exception 'FAIL: stranger can read private share'; end if;

  -- Archive after the share. The private reference survives without copying
  -- the unpublished entry; future attempts to share it must be rejected.
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.manage_catalogue_collection(collection,'archive',public.read_catalogue_collection_management_review(collection),null,'Archive share fixture');
  select to_jsonb(r)-array['id','created_at','verified_at','verified_by'] into snap from public.activities r where id=later_archived;
  perform public.apply_catalogue_lifecycle_action(later_archived,'archive',snap,'Archive share fixture');
  perform set_config('request.jwt.claim.sub',sender::text,true);
  if not exists(select 1 from public.direct_message_catalogue_shares where message_id=m4 and target_id=later_archived)
    or not exists(select 1 from public.direct_message_catalogue_shares where message_id=m3 and target_id=collection)
  then raise exception 'FAIL: historical message reference was removed'; end if;
  for candidate in select * from (values ('experience',later_archived),('collection',collection)) as v(kind,id) loop
    begin
      perform public.send_catalogue_share(recipient,candidate.kind,candidate.id,null);
      raise exception using errcode='XX000',message='FAIL: archived target was newly shared';
    exception when invalid_parameter_value then null; end;
  end loop;
  if (select count(*) from public.messages where conversation_id=conversation)<>6 then raise exception 'FAIL: archived target left a message'; end if;
end;
$test$;
reset role;

do $test$
begin
  if has_function_privilege('anon','public.send_catalogue_share(uuid,text,uuid,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.send_catalogue_share(uuid,text,uuid,text)','EXECUTE')
    or has_function_privilege('authenticated','public.guard_shared_message_identity()','EXECUTE')
    or has_table_privilege('anon','public.direct_message_catalogue_shares','SELECT')
    or has_any_column_privilege('authenticated','public.direct_message_catalogue_shares','INSERT,UPDATE')
    or has_table_privilege('authenticated','public.direct_message_catalogue_shares','DELETE,TRUNCATE')
  then raise exception 'FAIL: catalogue share grants are too broad'; end if;
end;
$test$;
rollback;
select 'PASS: private catalogue shares, participant privacy, atomic sends, archived targets, ordinary messages, read receipts and tamper resistance';
