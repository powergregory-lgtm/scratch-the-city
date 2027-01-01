-- Read-only administrator interface contracts. No change to existing grants,
-- editorial RPCs, profile policies, or appointment mutation functions.
begin;
do $guard$
begin
 if (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure) is distinct from '7d8962b8834821dc27897ed66bcfedca'
 or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.grant_catalogue_admin_scope(uuid,text,uuid,text)'::regprocedure) is distinct from 'd71c4e3d0b8ff166e4b636b98c7dc6ca'
 or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.has_catalogue_city_scope(uuid)'::regprocedure) is distinct from 'c5280d47b0573cf2229bf0828f5801c8'
 then raise exception 'Unexpected regional authority foundation.'; end if;
end;
$guard$;

-- Caller only: no private appointment reasons, other identities or audit actors.
-- Scope list includes regions with zero mapped cities, so access is not inferred
-- from the current city count. City IDs come from the canonical predicate.
create function public.read_my_catalogue_admin_access()
returns jsonb language sql stable security definer set search_path='' as $access$
 select jsonb_build_object(
  'user_id',auth.uid(),
  'is_global',coalesce(public.is_catalogue_admin(),false),
  'scopes',coalesce((select jsonb_agg(jsonb_build_object(
    'scope_type',s.scope_type,'country_id',s.country_id,'region_id',s.region_id,'city_id',s.city_id) order by s.id)
    from public.catalogue_admin_scopes s where s.user_id=auth.uid() and s.revoked_at is null),'[]'::jsonb),
  'city_ids',coalesce((select jsonb_agg(c.id order by c.id) from public.cities c where public.has_catalogue_city_scope(c.id)),'[]'::jsonb)
 );
$access$;

-- Exact match only (case-insensitive, optional leading @). Fail closed if
-- legacy case variants make an account ambiguous. No profile enumeration.
create function public.find_catalogue_admin_member(p_username text)
returns jsonb language plpgsql stable security definer set search_path='' as $lookup$
declare v_name text:=lower(regexp_replace(btrim(coalesce(p_username,'')),'^@','')); v_result jsonb; v_count integer;
begin
 if auth.uid() is null or not public.is_catalogue_admin() then
   raise exception using errcode='42501',message='Global administrator access is required.';
 end if;
 if char_length(v_name) not between 1 and 100 then raise exception 'Enter an exact username.'; end if;
 select count(*), (jsonb_agg(jsonb_build_object('id',p.id,'username',p.username,'is_global',exists(select 1 from public.catalogue_admins a where a.user_id=p.id))))->0
 into v_count,v_result from public.profiles p join auth.users u on u.id=p.id where lower(p.username)=v_name;
 if v_count>1 then raise exception 'That username is ambiguous. No member selected.'; end if;
 return v_result;
end;
$lookup$;

-- Paginated audit labels, only for identities already present in the
-- global-only assignment audit. Deleted accounts retain the subject UUID.
create function public.read_catalogue_admin_assignments(p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $audit$
begin
 if auth.uid() is null or not public.is_catalogue_admin() then
   raise exception using errcode='42501',message='Global administrator access is required.';
 end if;
 if p_offset is null or p_offset<0 then raise exception 'Invalid assignment page.'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.granted_at desc,q.id desc) from (
   select s.*,p.username,k.name as country_name,r.name as region_name,r.country as region_country,
     c.name as city_name,c.country as city_country
   from public.catalogue_admin_scopes s
   left join public.profiles p on p.id=s.user_id
   left join public.catalogue_countries k on k.id=s.country_id
   left join public.catalogue_regions r on r.id=s.region_id
   left join public.cities c on c.id=s.city_id
   order by s.granted_at desc,s.id desc limit 50 offset p_offset
 ) q),'[]'::jsonb);
end;
$audit$;
revoke all on function public.read_my_catalogue_admin_access(),public.find_catalogue_admin_member(text),public.read_catalogue_admin_assignments(integer) from public,anon,authenticated;
grant execute on function public.read_my_catalogue_admin_access(),public.find_catalogue_admin_member(text),public.read_catalogue_admin_assignments(integer) to authenticated;
notify pgrst,'reload schema';
commit;
