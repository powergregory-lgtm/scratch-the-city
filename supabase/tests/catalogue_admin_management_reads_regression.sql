-- Disposable only; all actions roll back.
begin;
insert into auth.users(id) values('84400000-0000-4000-8000-000000000001');
insert into public.profiles(id,is_public,username) values('84400000-0000-4000-8000-000000000001',false,'fixture-admin-private');
insert into public.catalogue_regions(id,country,name,region_kind) values('84400000-0000-4000-8000-000000000002','Fixture Country','Empty fixture region','Province');
set role anon;
do $test$
begin
 if has_function_privilege('anon','public.read_my_catalogue_admin_access()','EXECUTE')
 or has_function_privilege('anon','public.find_catalogue_admin_member(text)','EXECUTE')
 or has_function_privilege('anon','public.read_catalogue_admin_assignments(integer)','EXECUTE')
 then raise exception 'FAIL: anonymous administration read privilege'; end if;
end;
$test$;
reset role;
set role authenticated;
do $test$
declare
 a uuid:='00000000-0000-4000-8000-000000000001';
 m uuid:='84400000-0000-4000-8000-000000000001';
 o uuid:='00000000-0000-4000-8000-000000000004';
 x uuid:='84000000-0000-4000-8000-000000000001';
 r uuid:='84400000-0000-4000-8000-000000000002';
 g uuid; h uuid; v jsonb;
begin
 perform set_config('request.jwt.claim.sub',o::text,true);
 v:=public.read_my_catalogue_admin_access();
 if v->>'user_id' is distinct from o::text or v->>'is_global' is distinct from 'false' or v->'scopes' is distinct from '[]'::jsonb or v->'city_ids' is distinct from '[]'::jsonb
 then raise exception 'FAIL: ordinary access contract'; end if;
 begin
  perform public.find_catalogue_admin_member('fixture-admin-private');
  raise exception using errcode='XX000',message='FAIL: ordinary private identity lookup';
 exception when insufficient_privilege then null; end;
 begin
  perform public.read_catalogue_admin_assignments(0);
  raise exception using errcode='XX000',message='FAIL: ordinary audit read';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 v:=public.find_catalogue_admin_member(' @FIXTURE-ADMIN-PRIVATE ');
 if v is distinct from jsonb_build_object('id',m,'username','fixture-admin-private','is_global',false)
 or public.find_catalogue_admin_member('fixture-admin') is not null then raise exception 'FAIL: exact private identity lookup'; end if;
 v:=public.read_my_catalogue_admin_access();
 if v->>'is_global' is distinct from 'true' or not (v->'city_ids' ? x::text) then raise exception 'FAIL: global access contract'; end if;
 g:=public.grant_catalogue_admin_scope(m,'region',r,'Private fixture reason');
 h:=public.grant_catalogue_admin_scope(m,'city',x,'Independent city reason');
 v:=public.read_catalogue_admin_assignments(0);
 if jsonb_array_length(v)<>2 or not exists(select 1 from jsonb_array_elements(v) e where e->>'id'=g::text and e->>'username'='fixture-admin-private' and e->>'region_name'='Empty fixture region' and e->>'grant_reason'='Private fixture reason')
 or public.read_catalogue_admin_assignments(50) is distinct from '[]'::jsonb then raise exception 'FAIL: global audit labels or pagination'; end if;
 perform set_config('request.jwt.claim.sub',m::text,true);
 v:=public.read_my_catalogue_admin_access();
 if v->>'is_global' is distinct from 'false' or jsonb_array_length(v->'scopes')<>2 or v->'city_ids' is distinct from jsonb_build_array(x)
 or exists(select 1 from jsonb_array_elements(v->'scopes') e where e ? 'grant_reason' or e ? 'granted_by' or e ? 'user_id')
 then raise exception 'FAIL: scoped access contract'; end if;
 begin
  perform public.find_catalogue_admin_member('fixture-admin-private');
  raise exception using errcode='XX000',message='FAIL: scoped private identity lookup';
 exception when insufficient_privilege then null; end;
 begin
  perform public.read_catalogue_admin_assignments(0);
  raise exception using errcode='XX000',message='FAIL: scoped audit read';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.revoke_catalogue_admin_scope(h,'City revoke');
 perform set_config('request.jwt.claim.sub',m::text,true);
 v:=public.read_my_catalogue_admin_access();
 if jsonb_array_length(v->'scopes')<>1 or v->'scopes'->0->>'region_id' is distinct from r::text or v->'city_ids' is distinct from '[]'::jsonb then raise exception 'FAIL: empty region role'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.revoke_catalogue_admin_scope(g,'Region revoke');
 v:=public.read_catalogue_admin_assignments(0);
 if not exists(select 1 from jsonb_array_elements(v) e where e->>'id'=g::text and e->>'revoke_reason'='Region revoke' and e->>'revoked_at' is not null) then raise exception 'FAIL: revoked audit label'; end if;
 perform set_config('request.jwt.claim.sub',m::text,true);
 v:=public.read_my_catalogue_admin_access();
 if v->'scopes' is distinct from '[]'::jsonb or v->'city_ids' is distinct from '[]'::jsonb then raise exception 'FAIL: revoked role remains'; end if;
end;
$test$;
reset role;
rollback;
select 'PASS: private exact username lookup, own role discovery, global audit and revoked access' as result;
