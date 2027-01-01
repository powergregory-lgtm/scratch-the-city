-- Disposable fixture only; all new actions rolled back.
begin;
do $test$
begin
 if exists(select 1 from public.notifications where official_nomination_id is not null)
 or has_function_privilege('authenticated','public.notify_official_nomination_transition()','EXECUTE')
 or has_function_privilege('anon','public.notify_official_nomination_transition()','EXECUTE')
 then raise exception 'FAIL: backfill or trigger privilege'; end if;
end;
$test$;
insert into public.activities(id,city_id,title,publication_status,verification_status,is_official_city_list,verified_by,verified_at)
values
 ('99400000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Notification nomination fixture A','published','verified',false,'00000000-0000-4000-8000-000000000001',now()),
 ('99400000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Notification nomination fixture B','published','verified',false,'00000000-0000-4000-8000-000000000001',now());
set role authenticated;
do $test$
declare
 m uuid:='00000000-0000-4000-8000-000000000002';
 a uuid:='00000000-0000-4000-8000-000000000001';
 a2 uuid:='00000000-0000-4000-8000-000000000003';
 o uuid:='00000000-0000-4000-8000-000000000004';
 activity uuid:='99400000-0000-4000-8000-000000000001';
 b uuid:='99400000-0000-4000-8000-000000000002';
 n uuid; notice uuid; t timestamptz; r jsonb; snapshot jsonb; changed integer;
begin
 perform set_config('request.jwt.claim.sub',m::text,true);
 r:=public.save_official_nomination(activity,'Local significance');
 n:=(r->'nomination'->>'id')::uuid; t:=(r->'nomination'->>'updated_at')::timestamptz;
 if exists(select 1 from public.notifications where official_nomination_id=n) then raise exception 'FAIL: self alert'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 select id into strict notice from public.notifications where official_nomination_id=n and notification_type='official_nomination_received' and actor_id=m and recipient_id=a and read_at is null;
 perform set_config('request.jwt.claim.sub',a2::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n and notification_type='official_nomination_received' and actor_id=m and recipient_id=a2)<>1 then raise exception 'FAIL: second admin fanout'; end if;
 perform set_config('request.jwt.claim.sub',o::text,true);
 if exists(select 1 from public.notifications where official_nomination_id=n) then raise exception 'FAIL: outsider read'; end if;
 update public.notifications set read_at=now() where id=notice;
 get diagnostics changed=row_count;
 if changed<>0 then raise exception 'FAIL: outsider mark read'; end if;
 perform set_config('request.jwt.claim.sub',m::text,true);
 begin
   insert into public.notifications(recipient_id,actor_id,notification_type,official_nomination_id) values(m,a,'official_nomination_accepted',n);
   raise exception using errcode='XX000',message='FAIL: forged notification';
 exception when insufficient_privilege then null; end;
 r:=public.save_official_nomination(activity,'More detail',n,t);
 t:=(r->'nomination'->>'updated_at')::timestamptz;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n)<>1 then raise exception 'FAIL: pending edit alert'; end if;
 begin
   perform public.review_official_nomination(n,t-interval '1 second','decline','Stale');
   raise exception using errcode='XX000',message='FAIL: stale review';
 exception when raise_exception then if sqlerrm<>'This nomination has changed. Refresh and review it again.' then raise; end if; end;
 update public.notifications set read_at=clock_timestamp() where id=notice;
 if not exists(select 1 from public.notifications where id=notice and read_at is not null) then raise exception 'FAIL: own mark read'; end if;
 r:=public.review_official_nomination(n,t,'request_changes','More detail please');
 t:=(r->'nomination'->>'updated_at')::timestamptz;
 perform set_config('request.jwt.claim.sub',m::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n and notification_type='official_nomination_changes_requested' and actor_id=a)<>1 then raise exception 'FAIL: changes notice'; end if;
 r:=public.save_official_nomination(activity,'Revised details',n,t);
 t:=(r->'nomination'->>'updated_at')::timestamptz;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n and notification_type='official_nomination_resubmitted')<>1 then raise exception 'FAIL: resubmit notice'; end if;
 perform set_config('request.jwt.claim.sub',a2::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n and notification_type='official_nomination_resubmitted')<>1 then raise exception 'FAIL: second admin resubmit'; end if;
 select jsonb_build_object('city_id',x.city_id,'title',x.title,'description',x.description,'category',x.category,'estimated_minutes',x.estimated_minutes,'address',x.address,'website_url',x.website_url,'image_url',x.image_url,'publication_status',x.publication_status,'verification_status',x.verification_status,'is_official_city_list',x.is_official_city_list) into snapshot from public.activities x where id=activity;
 r:=public.review_official_nomination(n,t,'accept','Approved',snapshot);
 perform set_config('request.jwt.claim.sub',m::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n)<>2 or not exists(select 1 from public.notifications where official_nomination_id=n and notification_type='official_nomination_accepted' and actor_id=a2) then raise exception 'FAIL: accept notice'; end if;
 begin
   update public.notifications set official_nomination_id=null where official_nomination_id=n;
   raise exception using errcode='XX000',message='FAIL: forged target';
 exception when insufficient_privilege then null; end;
 r:=public.save_official_nomination(b,'Second nomination');
 n:=(r->'nomination'->>'id')::uuid; t:=(r->'nomination'->>'updated_at')::timestamptz;
 perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.review_official_nomination(n,t,'decline','Keep Off Grid');
 perform set_config('request.jwt.claim.sub',m::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n and notification_type='official_nomination_declined')<>1 then raise exception 'FAIL: decline notice'; end if;
 r:=public.save_official_nomination(b,'New request');
 n:=(r->'nomination'->>'id')::uuid; t:=(r->'nomination'->>'updated_at')::timestamptz;
 perform public.withdraw_official_nomination(n,t);
 if exists(select 1 from public.notifications where official_nomination_id=n) then raise exception 'FAIL: withdrawal self notice'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n)<>1 then raise exception 'FAIL: withdrawal extra notice'; end if;
 r:=public.save_official_nomination(b,'Admin nomination');
 n:=(r->'nomination'->>'id')::uuid;
 if exists(select 1 from public.notifications where official_nomination_id=n) then raise exception 'FAIL: admin self alert'; end if;
 perform set_config('request.jwt.claim.sub',a2::text,true);
 if (select count(*) from public.notifications where official_nomination_id=n and notification_type='official_nomination_received')<>1 then raise exception 'FAIL: other admin missing'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: official nomination notification fanout, transitions, privacy and mark-read safeguards' as result;
