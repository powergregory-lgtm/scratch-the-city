-- Disposable database only; all fixtures and actions rolled back.
begin;
insert into public.activities(id,city_id,title,publication_status,verification_status,is_official_city_list,verified_by,verified_at)
select v.id,v.city_id,v.title,'published','verified',false,'00000000-0000-4000-8000-000000000001'::uuid,now()
from (values
 ('84200000-0000-4000-8000-000000000001'::uuid,'84000000-0000-4000-8000-000000000001'::uuid,'Scoped alert X'),
 ('84200000-0000-4000-8000-000000000002'::uuid,'84000000-0000-4000-8000-000000000002'::uuid,'Scoped alert Y'),
 ('84200000-0000-4000-8000-000000000003'::uuid,(select id from public.cities where name='Paris' and country='France'),'Scoped alert P'),
 ('84200000-0000-4000-8000-000000000004'::uuid,'84000000-0000-4000-8000-000000000001'::uuid,'Scoped actor alert')
) v(id,city_id,title);
set role authenticated;
do $test$
declare
  a uuid:='00000000-0000-4000-8000-000000000001';
  m uuid:='00000000-0000-4000-8000-000000000003';
  ca uuid:='00000000-0000-4000-8000-000000000002';
  ci uuid:='00000000-0000-4000-8000-000000000004';
  x uuid:='84000000-0000-4000-8000-000000000001';
  y uuid:='84000000-0000-4000-8000-000000000002';
  p uuid; k uuid; g uuid; h uuid; overlap uuid;
  ax uuid:='84200000-0000-4000-8000-000000000001';
  ay uuid:='84200000-0000-4000-8000-000000000002';
  ap uuid:='84200000-0000-4000-8000-000000000003';
  own_a uuid:='84200000-0000-4000-8000-000000000004';
  sx uuid; sy uuid; sp uuid; nx uuid; ny uuid; np uuid;
  own_s uuid; own_n uuid; after_s uuid; after_n uuid; notice uuid;
  tx timestamptz; ntx timestamptz; r jsonb; changed integer;
begin
  perform set_config('request.jwt.claim.sub',a::text,true);
  select id into strict p from public.cities where name='Paris' and country='France';
  select id into strict k from public.catalogue_countries where name='Fixture Country';
  g:=public.grant_catalogue_admin_scope(ca,'country',k,'Country notice fixture');
  overlap:=public.grant_catalogue_admin_scope(ca,'city',x,'Overlapping notice fixture');
  h:=public.grant_catalogue_admin_scope(ci,'city',x,'City notice fixture');
  perform set_config('request.jwt.claim.sub',m::text,true);
  r:=public.save_catalogue_suggestion(x,'Scoped alert suggestion X',null,null);
  sx:=(r->'submission'->>'id')::uuid; tx:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(y,'Scoped alert suggestion Y',null,null);
  sy:=(r->'submission'->>'id')::uuid;
  r:=public.save_catalogue_suggestion(p,'Scoped alert suggestion P',null,null);
  sp:=(r->'submission'->>'id')::uuid;
  r:=public.save_official_nomination(ax,'Nomination X');
  nx:=(r->'nomination'->>'id')::uuid; ntx:=(r->'nomination'->>'updated_at')::timestamptz;
  r:=public.save_official_nomination(ay,'Nomination Y');
  ny:=(r->'nomination'->>'id')::uuid;
  r:=public.save_official_nomination(ap,'Nomination P');
  np:=(r->'nomination'->>'id')::uuid;
  if exists(select 1 from public.notifications where catalogue_submission_id in(sx,sy,sp) or official_nomination_id in(nx,ny,np))
  then raise exception 'FAIL: global actor received own notice'; end if;

  perform set_config('request.jwt.claim.sub',a::text,true);
  if (select count(*) from public.notifications where catalogue_submission_id in(sx,sy,sp) and notification_type='catalogue_submission_received')<>3
    or (select count(*) from public.notifications where official_nomination_id in(nx,ny,np) and notification_type='official_nomination_received')<>3
  then raise exception 'FAIL: global fanout'; end if;
  perform set_config('request.jwt.claim.sub',ca::text,true);
  if (select count(*) from public.notifications where catalogue_submission_id in(sx,sy) and notification_type='catalogue_submission_received')<>2
    or (select count(*) from public.notifications where official_nomination_id in(nx,ny) and notification_type='official_nomination_received')<>2
    or exists(select 1 from public.notifications where catalogue_submission_id=sp or official_nomination_id=np)
  then raise exception 'FAIL: country fanout or overlap duplicate'; end if;
  perform set_config('request.jwt.claim.sub',ci::text,true);
  select id into strict notice from public.notifications where catalogue_submission_id=sx and notification_type='catalogue_submission_received';
  if (select count(*) from public.notifications where official_nomination_id=nx and notification_type='official_nomination_received')<>1
    or exists(select 1 from public.notifications where catalogue_submission_id in(sy,sp) or official_nomination_id in(ny,np))
  then raise exception 'FAIL: city fanout'; end if;
  begin
    perform public.catalogue_notification_reviewers(x);
    raise exception using errcode='XX000',message='FAIL: private reviewer directory accessible';
  exception when insufficient_privilege then null; end;
  r:=public.review_official_nomination(nx,ntx,'request_changes','Please expand');
  ntx:=(r->'nomination'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(x,'Scoped actor own suggestion',null,null);
  own_s:=(r->'submission'->>'id')::uuid;
  r:=public.save_official_nomination(own_a,'Scoped actor own nomination');
  own_n:=(r->'nomination'->>'id')::uuid;
  if exists(select 1 from public.notifications where catalogue_submission_id=own_s or official_nomination_id=own_n)
  then raise exception 'FAIL: scoped actor received own notice'; end if;

  perform set_config('request.jwt.claim.sub',m::text,true);
  if (select count(*) from public.notifications where official_nomination_id=nx and notification_type='official_nomination_changes_requested' and actor_id=ci)<>1
  then raise exception 'FAIL: owner decision notice'; end if;
  r:=public.save_official_nomination(ax,'Expanded nomination',nx,ntx);
  ntx:=(r->'nomination'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(x,'Scoped alert suggestion X edited',null,null,sx,tx);
  tx:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(y,'Scoped alert suggestion X relocated',null,null,sx,tx);
  tx:=(r->'submission'->>'updated_at')::timestamptz;

  perform set_config('request.jwt.claim.sub',ca::text,true);
  if (select count(*) from public.notifications where official_nomination_id=nx and notification_type='official_nomination_resubmitted')<>1
    or (select count(*) from public.notifications where catalogue_submission_id=sx and notification_type='catalogue_submission_resubmitted')<>1
    or (select count(*) from public.notifications where catalogue_submission_id=own_s and notification_type='catalogue_submission_received')<>1
    or (select count(*) from public.notifications where official_nomination_id=own_n and notification_type='official_nomination_received')<>1
  then raise exception 'FAIL: resubmission, relocation or scoped actor fanout'; end if;
  perform set_config('request.jwt.claim.sub',ci::text,true);
  if (select count(*) from public.notifications where catalogue_submission_id=sx)<>1
    or exists(select 1 from public.catalogue_submissions where id=sx)
    or (select count(*) from public.notifications where official_nomination_id=nx and notification_type='official_nomination_resubmitted')<>1
  then raise exception 'FAIL: old territory access or notice history'; end if;
  update public.notifications set read_at=now() where id=notice;
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'FAIL: historical notice mark read'; end if;

  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.revoke_catalogue_admin_scope(g,'Revoke country grant');
  perform public.revoke_catalogue_admin_scope(h,'Revoke city grant');
  perform set_config('request.jwt.claim.sub',m::text,true);
  r:=public.save_catalogue_suggestion(x,'Scoped alert after revocation X',null,null);
  after_s:=(r->'submission'->>'id')::uuid;
  -- The existing Y nomination must not be duplicated; use a new suggestion
  -- and a new pending relocation instead to test country grant withdrawal.
  r:=public.save_catalogue_suggestion(y,'Scoped alert after revocation Y',null,null);
  after_n:=(r->'submission'->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',ca::text,true);
  if (select count(*) from public.notifications where catalogue_submission_id=after_s)<>1
    or exists(select 1 from public.notifications where catalogue_submission_id=after_n)
  then raise exception 'FAIL: independent overlapping grant after revocation'; end if;
  perform set_config('request.jwt.claim.sub',ci::text,true);
  if exists(select 1 from public.notifications where catalogue_submission_id in(after_s,after_n))
    or exists(select 1 from public.catalogue_official_nominations where id=nx)
    or not exists(select 1 from public.notifications where official_nomination_id=nx)
  then raise exception 'FAIL: revoked access or history'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.revoke_catalogue_admin_scope(overlap,'Revoke remaining city grant');
  perform set_config('request.jwt.claim.sub',ca::text,true);
  if exists(select 1 from public.catalogue_submissions where id=after_s)
  then raise exception 'FAIL: fully revoked access'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: scoped notification fanout, overlap deduplication, relocation, owner notices and revocation' as result;
