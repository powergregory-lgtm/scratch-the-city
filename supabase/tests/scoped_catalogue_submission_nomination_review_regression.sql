-- Disposable database only; all fixture changes roll back.
begin;
-- Seed verified published rows as fixture owner, not via the restricted
-- authenticated draft editor. Every seeded row is rolled back.
insert into public.activities(id,city_id,title,publication_status,verification_status,is_official_city_list,verified_by,verified_at)
select v.id,v.city_id,v.title,'published','verified',false,'00000000-0000-4000-8000-000000000001'::uuid,now()
from (values
 ('84100000-0000-4000-8000-000000000001'::uuid,'84000000-0000-4000-8000-000000000001'::uuid,'Scoped review existing X'),
 ('84100000-0000-4000-8000-000000000002'::uuid,'84000000-0000-4000-8000-000000000002'::uuid,'Scoped review existing Y'),
 ('84100000-0000-4000-8000-000000000003'::uuid,(select id from public.cities where name='Paris' and country='France'),'Scoped review existing P'),
 ('84100000-0000-4000-8000-000000000004'::uuid,'84000000-0000-4000-8000-000000000001'::uuid,'Scoped reviewer own nomination')
) v(id,city_id,title);
set role authenticated;
do $test$
declare
  a uuid:='00000000-0000-4000-8000-000000000001';
  -- Account 003 is an existing global fixture admin; it can submit as a member.
  m uuid:='00000000-0000-4000-8000-000000000003';
  country_admin uuid:='00000000-0000-4000-8000-000000000002';
  city_admin uuid:='00000000-0000-4000-8000-000000000004';
  x uuid:='84000000-0000-4000-8000-000000000001';
  y uuid:='84000000-0000-4000-8000-000000000002';
  p uuid; k uuid; g uuid; h uuid;
  ax uuid; ay uuid; ap uuid; own_activity uuid; result_activity uuid;
  sx uuid; sy uuid; sp uuid; own_s uuid; link_s uuid;
  nx uuid; ny uuid; np uuid; own_n uuid;
  tx timestamptz; ty timestamptz; tp timestamptz; own_t timestamptz;
  ntx timestamptz; nty timestamptz; ntp timestamptz; own_nt timestamptz; link_t timestamptz;
  r jsonb; snap jsonb;
begin
  perform set_config('request.jwt.claim.sub',a::text,true);
  select id into strict p from public.cities where name='Paris' and country='France';
  select id into strict k from public.catalogue_countries where name='Fixture Country';
  g:=public.grant_catalogue_admin_scope(country_admin,'country',k,'Country review fixture');
  h:=public.grant_catalogue_admin_scope(city_admin,'city',x,'City review fixture');
  ax:='84100000-0000-4000-8000-000000000001';
  ay:='84100000-0000-4000-8000-000000000002';
  ap:='84100000-0000-4000-8000-000000000003';
  own_activity:='84100000-0000-4000-8000-000000000004';

  perform set_config('request.jwt.claim.sub',m::text,true);
  r:=public.save_catalogue_suggestion(x,'Scoped review draft X',null,null);
  sx:=(r->'submission'->>'id')::uuid; tx:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(y,'Scoped review draft Y',null,null);
  sy:=(r->'submission'->>'id')::uuid; ty:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(p,'Scoped review draft P',null,null);
  sp:=(r->'submission'->>'id')::uuid; tp:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(y,'Scoped review existing link',null,null);
  link_s:=(r->'submission'->>'id')::uuid; link_t:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_official_nomination(ax,'Nomination X');
  nx:=(r->'nomination'->>'id')::uuid; ntx:=(r->'nomination'->>'updated_at')::timestamptz;
  r:=public.save_official_nomination(ay,'Nomination Y');
  ny:=(r->'nomination'->>'id')::uuid; nty:=(r->'nomination'->>'updated_at')::timestamptz;
  r:=public.save_official_nomination(ap,'Nomination P');
  np:=(r->'nomination'->>'id')::uuid; ntp:=(r->'nomination'->>'updated_at')::timestamptz;

  perform set_config('request.jwt.claim.sub',city_admin::text,true);
  if public.is_catalogue_admin()
    or (select count(*) from public.catalogue_submissions where id in(sx,sy,sp))<>1
    or not exists(select 1 from public.catalogue_submissions where id=sx)
    or (select count(*) from public.catalogue_official_nominations where id in(nx,ny,np))<>1
    or not exists(select 1 from public.catalogue_official_nominations where id=nx)
    or (select count(*) from public.catalogue_official_nomination_events where nomination_id in(nx,ny,np))<>1
    or not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=nx)
  then raise exception 'FAIL: city review privacy'; end if;
  begin
    perform public.review_catalogue_submission(sy,ty,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: foreign submission review';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_official_nomination(ny,nty,'decline','Foreign');
    raise exception using errcode='XX000',message='FAIL: foreign nomination review';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_catalogue_submission(sx,tx,'approve_existing',null,ay,'Scoped review existing Y');
    raise exception using errcode='XX000',message='FAIL: link to foreign city';
  exception when raise_exception then if sqlerrm<>'Choose a current draft or published experience in the same city.' then raise; end if; end;
  begin
    perform public.review_catalogue_submission(sx,tx-interval '1 second','approve_draft');
    raise exception using errcode='XX000',message='FAIL: stale submission review';
  exception when raise_exception then if sqlerrm<>'This submission has changed. Refresh and review it again.' then raise; end if; end;
  r:=public.review_catalogue_submission(sx,tx,'approve_draft');
  result_activity:=(r->'submission'->>'resulting_activity_id')::uuid;
  if not exists(select 1 from public.activities where id=result_activity and city_id=x and publication_status='draft' and verification_status='unverified' and not is_official_city_list)
  then raise exception 'FAIL: scoped draft approval'; end if;
  r:=public.review_official_nomination(nx,ntx,'request_changes','More detail please');
  ntx:=(r->'nomination'->>'updated_at')::timestamptz;
  r:=public.save_catalogue_suggestion(x,'Scoped own request',null,null);
  own_s:=(r->'submission'->>'id')::uuid; own_t:=(r->'submission'->>'updated_at')::timestamptz;
  r:=public.save_official_nomination(own_activity,'Own nomination');
  own_n:=(r->'nomination'->>'id')::uuid; own_nt:=(r->'nomination'->>'updated_at')::timestamptz;
  begin
    perform public.review_catalogue_submission(own_s,own_t,'approve_draft');
    raise exception using errcode='XX000',message='FAIL: self submission review';
  exception when raise_exception then if sqlerrm<>'You cannot review your own submission.' then raise; end if; end;
  begin
    perform public.review_official_nomination(own_n,own_nt,'decline','Own review');
    raise exception using errcode='XX000',message='FAIL: self nomination review';
  exception when raise_exception then if sqlerrm<>'You cannot review your own nomination.' then raise; end if; end;
  begin
    update public.catalogue_submissions set status='declined' where id=sy;
    raise exception using errcode='XX000',message='FAIL: direct submission update';
  exception when insufficient_privilege then null; end;
  begin
    update public.catalogue_official_nominations set status='withdrawn' where id=nx;
    raise exception using errcode='XX000',message='FAIL: direct nomination update';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',m::text,true);
  if not exists(select 1 from public.catalogue_submissions where id=sx and status='approved' and reviewer_id=city_admin)
    or not exists(select 1 from public.catalogue_official_nominations where id=nx and status='changes_requested')
    or not exists(select 1 from public.notifications where recipient_id=m and actor_id=city_admin and catalogue_submission_id=sx and notification_type='catalogue_submission_approved')
    or not exists(select 1 from public.notifications where recipient_id=m and actor_id=city_admin and official_nomination_id=nx and notification_type='official_nomination_changes_requested')
  then raise exception 'FAIL: owner decision or notification'; end if;
  r:=public.save_official_nomination(ax,'Revised nomination X',nx,ntx);
  ntx:=(r->'nomination'->>'updated_at')::timestamptz;

  perform set_config('request.jwt.claim.sub',country_admin::text,true);
  if public.is_catalogue_admin()
    or (select count(*) from public.catalogue_submissions where id in(sx,sy,sp))<>2
    or exists(select 1 from public.catalogue_submissions where id=sp)
    or (select count(*) from public.catalogue_official_nominations where id in(nx,ny,np))<>2
    or exists(select 1 from public.catalogue_official_nomination_events where nomination_id=np)
  then raise exception 'FAIL: country review privacy'; end if;
  r:=public.review_catalogue_submission(link_s,link_t,'approve_existing',null,ay,'Scoped review existing Y');
  if (r->'submission'->>'resulting_activity_id')::uuid<>ay then raise exception 'FAIL: scoped existing approval'; end if;
  r:=public.review_catalogue_submission(sy,ty,'decline','Country decision');
  select to_jsonb(v)-array['id','created_at','verified_at','verified_by'] into snap from public.activities v where id=ax;
  r:=public.review_official_nomination(nx,ntx,'accept','Official review',snap);
  if not exists(select 1 from public.activities where id=ax and is_official_city_list)
    or not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=nx and action='accept')
  then raise exception 'FAIL: scoped official membership or history'; end if;
  begin
    perform public.review_official_nomination(np,ntp,'decline','Foreign');
    raise exception using errcode='XX000',message='FAIL: foreign country nomination review';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.revoke_catalogue_admin_scope(g,'End country review fixture');
  perform public.revoke_catalogue_admin_scope(h,'End city review fixture');
  if not exists(select 1 from public.catalogue_submissions where id=sp)
    or not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=np)
  then raise exception 'FAIL: global access changed'; end if;
  perform set_config('request.jwt.claim.sub',country_admin::text,true);
  if exists(select 1 from public.catalogue_submissions where id in(sx,sy))
    or exists(select 1 from public.catalogue_official_nominations where id in(nx,ny))
    or exists(select 1 from public.catalogue_official_nomination_events where nomination_id in(nx,ny))
  then raise exception 'FAIL: revoked reviewer private access'; end if;
  begin
    perform public.review_official_nomination(ny,nty,'decline','Revoked');
    raise exception using errcode='XX000',message='FAIL: revoked reviewer mutation';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',city_admin::text,true);
  if not exists(select 1 from public.catalogue_submissions where id=own_s)
    or not exists(select 1 from public.catalogue_official_nomination_events where nomination_id=own_n)
    or exists(select 1 from public.catalogue_official_nomination_events where nomination_id=nx)
  then raise exception 'FAIL: ordinary member ownership after revocation'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: scoped submission and nomination review, private queues, independent decisions and revocation' as result;
