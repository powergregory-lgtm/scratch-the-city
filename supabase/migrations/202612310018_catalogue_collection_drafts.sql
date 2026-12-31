-- STC: private collection drafting only. No changes to existing rows.
-- Admins can author and reorder canonical published experiences in a private draft.
-- Published/archived collection content and earned member achievements remain frozen.
begin;

create function public.read_catalogue_collection_draft(p_collection_id uuid)
returns jsonb
language plpgsql stable security definer set search_path=''
as $read$
declare v_snapshot jsonb;
begin
  if auth.uid() is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  select jsonb_build_object(
    'collection',to_jsonb(c),
    'links',coalesce((select jsonb_agg(to_jsonb(l) order by l.position,l.activity_id)
      from public.catalogue_collection_activities l where l.collection_id=c.id),'[]'::jsonb)
  ) into v_snapshot
  from public.catalogue_collections c
  where c.id=p_collection_id and c.publication_status='draft'
    and c.verification_status='unverified' and c.verified_at is null and c.verified_by is null;
  if v_snapshot is null then
    raise exception 'Only private, unverified collection drafts can be edited.';
  end if;
  return v_snapshot;
end;
$read$;
revoke all on function public.read_catalogue_collection_draft(uuid) from public,anon,authenticated;
grant execute on function public.read_catalogue_collection_draft(uuid) to authenticated;

create function public.save_catalogue_collection_draft(
  p_collection_id uuid,p_expected jsonb,p_title text,p_description text,p_category text,p_activity_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path=''
as $save$
declare
  v_user_id uuid:=auth.uid();
  v_id uuid:=p_collection_id;
  v_title text:=btrim(regexp_replace(normalize(coalesce(p_title,''), NFKC),'[[:space:]]+',' ','g'));
  v_description text:=nullif(btrim(coalesce(p_description,'')),'');
  v_category text:=nullif(btrim(coalesce(p_category,'')),'');
  v_old public.catalogue_collections%rowtype;
  v_snapshot jsonb;
  v_count integer;
begin
  if v_user_id is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if length(v_title) not between 1 and 160 then
    raise exception 'Enter a collection title of 1 to 160 characters.';
  end if;
  if length(coalesce(v_description,''))>4000 or length(coalesce(v_category,''))>80 then
    raise exception 'Collection description or category is too long.';
  end if;
  if p_activity_ids is null or coalesce(array_ndims(p_activity_ids),1)<>1 or cardinality(p_activity_ids)>500 then
    raise exception 'Provide an ordered list of at most 500 experiences.';
  end if;
  if array_position(p_activity_ids,null::uuid) is not null or
    (select count(distinct x) from unnest(p_activity_ids) as u(x))<>cardinality(p_activity_ids) then
    raise exception 'Collection experiences must be unique, valid IDs.';
  end if;
  -- Coordinate with the availability workflow and owner publication script:
  -- collection table, link table, then canonical activity rows in ID order.
  lock table public.catalogue_collections,public.catalogue_collection_activities in share row exclusive mode;
  if v_id is null then
    if p_expected is not null then raise exception 'A new draft must not have an existing snapshot.'; end if;
  else
    if jsonb_typeof(p_expected) is distinct from 'object' then
      raise exception 'Refresh and review the current collection draft before saving.';
    end if;
    select * into v_old from public.catalogue_collections where id=v_id for update;
    if not found or v_old.publication_status<>'draft' or v_old.verification_status<>'unverified'
      or v_old.verified_at is not null or v_old.verified_by is not null then
      raise exception 'Only private, unverified collection drafts can be edited.';
    end if;
    v_snapshot:=public.read_catalogue_collection_draft(v_id);
    if p_expected is distinct from v_snapshot then
      raise exception 'This collection draft changed. Refresh and review it before saving.';
    end if;
    -- Defensive check against a legacy draft that was previously visible.
    if exists(select 1 from public.user_saved_collections where collection_id=v_id) then
      raise exception 'This collection has member saves and requires a separate editorial review.';
    end if;
  end if;
  -- Avoid duplicate collections, including an archived original. Serialize the
  -- check with every client draft write; future publication uses the same lock.
  if exists(select 1 from public.catalogue_collections c where (v_id is null or c.id<>v_id)
    and lower(btrim(regexp_replace(normalize(c.title, NFKC),'[[:space:]]+',' ','g')))=lower(v_title)) then
    raise exception 'A collection already has this title. Use the existing collection instead.';
  end if;
  perform a.id from public.activities a where a.id=any(p_activity_ids) order by a.id for share;
  select count(*) into v_count from public.activities a where a.id=any(p_activity_ids) and a.publication_status='published';
  if v_count<>cardinality(p_activity_ids) then
    raise exception 'Only existing published experiences can be added. Remove unavailable items before saving.';
  end if;

  if v_id is null then
    insert into public.catalogue_collections(title,description,category,publication_status,verification_status,created_by)
    values(v_title,v_description,v_category,'draft','unverified',v_user_id)
    returning id into v_id;
  else
    update public.catalogue_collections set title=v_title,description=v_description,category=v_category,updated_at=clock_timestamp()
      where id=v_id;
  end if;
  -- Do not recreate retained links: preserve their added_at, change position only.
  -- This deletion is exclusively draft membership, never a catalogue experience,
  -- collection, saved item, completion, or an earned award.
  delete from public.catalogue_collection_activities l where l.collection_id=v_id and not(l.activity_id=any(p_activity_ids));
  insert into public.catalogue_collection_activities as l(collection_id,activity_id,position)
    select v_id,x,ordinality::integer from unnest(p_activity_ids) with ordinality as u(x,ordinality)
  on conflict(collection_id,activity_id) do update set position=excluded.position
    where l.position is distinct from excluded.position;
  return jsonb_build_object('success',true,'snapshot',public.read_catalogue_collection_draft(v_id));
end;
$save$;
revoke all on function public.save_catalogue_collection_draft(uuid,jsonb,text,text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.save_catalogue_collection_draft(uuid,jsonb,text,text,text,uuid[]) to authenticated;

-- Replace broad client administration writes with the guarded workflow; read
-- permissions, member saves, completion confirmation and owner SQL are unchanged.
revoke insert,update,delete,truncate on public.catalogue_collections,public.catalogue_collection_activities from public,anon,authenticated;
create policy "Client collection inserts require workflow" on public.catalogue_collections as restrictive for insert to anon,authenticated with check(false);
create policy "Client collection updates require workflow" on public.catalogue_collections as restrictive for update to anon,authenticated using(false) with check(false);
create policy "Client collection link inserts require workflow" on public.catalogue_collection_activities as restrictive for insert to anon,authenticated with check(false);
create policy "Client collection link updates require workflow" on public.catalogue_collection_activities as restrictive for update to anon,authenticated using(false) with check(false);
create policy "Client collection link deletes require workflow" on public.catalogue_collection_activities as restrictive for delete to anon,authenticated using(false);

do $guard$
declare
  t text;
  r text;
begin
  foreach t in array array['public.catalogue_collections','public.catalogue_collection_activities'] loop
    if not exists(select 1 from pg_class c where c.oid=to_regclass(t) and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls)))) then
      raise exception 'Expected collection RLS/owner foundation is missing: %',t;
    end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,t,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege(r,t,'INSERT,UPDATE')
        or not has_table_privilege(r,t,'SELECT') then
        raise exception 'Unexpected collection client privileges: %, %',r,t;
      end if;
    end loop;
  end loop;
  if has_function_privilege('anon','public.read_catalogue_collection_draft(uuid)','EXECUTE')
    or has_function_privilege('anon','public.save_catalogue_collection_draft(uuid,jsonb,text,text,text,uuid[])','EXECUTE')
    or not has_function_privilege('authenticated','public.read_catalogue_collection_draft(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.save_catalogue_collection_draft(uuid,jsonb,text,text,text,uuid[])','EXECUTE')
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collection_activities'::regclass
      and tgname='catalogue_collection_link_availability' and tgenabled<>'D')
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collections'::regclass
      and tgname='catalogue_collection_publication_availability' and tgenabled<>'D') then
    raise exception 'Expected guarded collection workflow or availability triggers are missing.';
  end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
