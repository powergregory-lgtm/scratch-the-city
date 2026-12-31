-- STC: separate collection verification and publication.
-- Existing published legacy collections remain unchanged; drafts stay private
-- until an administrator deliberately publishes an audited verified draft.
begin;

create function public.read_catalogue_collection_editorial_review(p_collection_id uuid)
returns jsonb
language plpgsql stable security definer set search_path=''
as $read$
declare v_snapshot jsonb;
begin
  if auth.uid() is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  -- Include exact current collection and link metadata plus canonical activity
  -- rows so that a stale review cannot verify/publish a changed checklist.
  select jsonb_build_object('collection',to_jsonb(c),'links',coalesce((
    select jsonb_agg(to_jsonb(l)||jsonb_build_object('activity',to_jsonb(a))
      order by l.position,l.activity_id)
    from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id
    where l.collection_id=c.id),'[]'::jsonb))
  into v_snapshot from public.catalogue_collections c
  where c.id=p_collection_id and c.publication_status in ('draft','published');
  if v_snapshot is null then raise exception 'This collection is not available for editorial review.'; end if;
  return v_snapshot;
end;
$read$;
revoke all on function public.read_catalogue_collection_editorial_review(uuid) from public,anon,authenticated;
grant execute on function public.read_catalogue_collection_editorial_review(uuid) to authenticated;

create function public.apply_catalogue_collection_editorial_action(
  p_collection_id uuid,p_action text,p_expected jsonb
) returns jsonb
language plpgsql security definer set search_path=''
as $apply$
declare
  v_user_id uuid:=auth.uid();
  v_old public.catalogue_collections%rowtype;
  v_new public.catalogue_collections%rowtype;
  v_snapshot jsonb;
  v_after jsonb;
  v_total integer;
  v_available integer;
  v_positions integer;
  v_min integer;
  v_max integer;
  v_title_key text;
begin
  if v_user_id is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if p_action is null or p_action not in ('verify','return_to_review','publish') then
    raise exception 'Unknown collection editorial action.';
  end if;
  if p_collection_id is null or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'Review the current collection before continuing.';
  end if;
  -- Lock in the same order as draft editing, availability changes and the
  -- controlled first-collection publication. Prevent membership/availability
  -- races while examining the current snapshot and transitioning the row.
  lock table public.catalogue_collections,public.catalogue_collection_activities in share row exclusive mode;
  select * into v_old from public.catalogue_collections where id=p_collection_id for update;
  if not found or v_old.publication_status not in ('draft','published') then
    raise exception 'This collection is not available for editorial review.';
  end if;
  perform a.id from public.activities a join public.catalogue_collection_activities l on l.activity_id=a.id
    where l.collection_id=p_collection_id order by a.id for share of a;
  v_snapshot:=public.read_catalogue_collection_editorial_review(p_collection_id);
  if p_expected is distinct from v_snapshot then
    raise exception 'This collection or its experiences changed. Refresh and review before continuing.';
  end if;
  if v_old.publication_status='draft' and exists(select 1 from public.user_saved_collections where collection_id=p_collection_id) then
    raise exception 'This collection has member saves and requires a separate editorial review.';
  end if;

  if p_action='return_to_review' then
    if v_old.publication_status<>'draft' or v_old.verification_status<>'verified' then
      raise exception 'Only a verified private collection draft can return to editing.';
    end if;
    update public.catalogue_collections set verification_status='unverified',verified_at=null,verified_by=null,updated_at=clock_timestamp()
      where id=p_collection_id returning * into strict v_new;
  else
    if p_action='verify' and (v_old.verification_status<>'unverified' or v_old.verified_at is not null or v_old.verified_by is not null) then
      raise exception 'Only an unverified collection can be verified.';
    end if;
    if p_action='publish' and (v_old.publication_status<>'draft' or v_old.verification_status<>'verified' or v_old.verified_at is null or v_old.verified_by is null) then
      raise exception 'Only a verified private collection draft can be published.';
    end if;
    v_title_key:=lower(btrim(regexp_replace(normalize(v_old.title, NFKC),'[[:space:]]+',' ','g')));
    if v_title_key='' or exists(select 1 from public.catalogue_collections c where c.id<>p_collection_id
      and lower(btrim(regexp_replace(normalize(c.title, NFKC),'[[:space:]]+',' ','g')))=v_title_key) then
      raise exception 'Resolve the missing or duplicate collection title before continuing.';
    end if;
    select count(*)::integer,(count(*) filter(where a.publication_status='published'))::integer,
      count(distinct l.position)::integer,min(l.position),max(l.position)
    into v_total,v_available,v_positions,v_min,v_max
    from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id
    where l.collection_id=p_collection_id;
    if v_total=0 then raise exception 'Add at least one published experience before verification or publication.'; end if;
    if v_available<>v_total then raise exception 'Every collection experience must be published. Resolve unavailable items before continuing.'; end if;
    if v_positions<>v_total or v_min<>1 or v_max<>v_total then
      raise exception 'Collection positions must be unique and consecutive starting at one.';
    end if;
    if p_action='verify' then
      update public.catalogue_collections set verification_status='verified',verified_at=clock_timestamp(),verified_by=v_user_id,updated_at=clock_timestamp()
        where id=p_collection_id returning * into strict v_new;
    else
      -- Existing availability trigger also checks published canonical links.
      update public.catalogue_collections set publication_status='published',updated_at=clock_timestamp()
        where id=p_collection_id returning * into strict v_new;
    end if;
  end if;

  if (to_jsonb(v_old)-array['publication_status','verification_status','verified_at','verified_by','updated_at'])
      is distinct from (to_jsonb(v_new)-array['publication_status','verification_status','verified_at','verified_by','updated_at']) then
    raise exception 'Editorial action attempted to change protected collection details.';
  end if;
  -- No collection membership, canonical activity, saved record or achievement write.
  v_after:=public.read_catalogue_collection_editorial_review(p_collection_id);
  if v_after->'links' is distinct from v_snapshot->'links' then
    raise exception 'Editorial action attempted to change protected checklist membership.';
  end if;
  return jsonb_build_object('success',true,'snapshot',v_after);
end;
$apply$;
revoke all on function public.apply_catalogue_collection_editorial_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.apply_catalogue_collection_editorial_action(uuid,text,jsonb) to authenticated;

do $guard$
declare
 t text;
 r text;
begin
  foreach t in array array['public.catalogue_collections','public.catalogue_collection_activities'] loop
    if not exists(select 1 from pg_class c where c.oid=to_regclass(t) and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls)))) then
      raise exception 'Expected protected collection RLS/owner foundation is missing: %',t;
    end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,t,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege(r,t,'INSERT,UPDATE')
        or not has_table_privilege(r,t,'SELECT') then
        raise exception 'Unexpected collection client privileges: %, %',r,t;
      end if;
    end loop;
  end loop;
  if (select count(*) from pg_policies where schemaname='public' and tablename in ('catalogue_collections','catalogue_collection_activities')
      and policyname in ('Client collection inserts require workflow','Client collection updates require workflow','Client collection link inserts require workflow','Client collection link updates require workflow','Client collection link deletes require workflow') and permissive='RESTRICTIVE')<>5
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collection_activities'::regclass and tgname='catalogue_collection_link_availability' and tgenabled<>'D')
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collections'::regclass and tgname='catalogue_collection_publication_availability' and tgenabled<>'D')
    or has_function_privilege('anon','public.read_catalogue_collection_editorial_review(uuid)','EXECUTE')
    or has_function_privilege('anon','public.apply_catalogue_collection_editorial_action(uuid,text,jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.read_catalogue_collection_editorial_review(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.apply_catalogue_collection_editorial_action(uuid,text,jsonb)','EXECUTE') then
    raise exception 'Expected protected collection draft or editorial workflow is missing.';
  end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
