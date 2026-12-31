-- STC: deliberate, audited revisions to verified published collection checklists.
-- Install workflow only. No existing collection, revision or member rows change.
begin;

-- The same review is used before submitting and under the writer's locks.
-- Passing null previews the current checklist; a proposed list additionally
-- includes the canonical activity rows so a stale addition cannot slip through.
create function public.read_catalogue_collection_revision_review(
  p_collection_id uuid,p_activity_ids uuid[] default null
) returns jsonb
language plpgsql stable security definer set search_path=''
as $review$
declare
  v_current jsonb;
  v_revision public.catalogue_collection_revisions%rowtype;
  v_ids uuid[];
  v_proposed_ids uuid[];
  v_proposed jsonb;
  v_count integer;
  v_available integer;
  v_positions integer;
  v_min integer;
  v_max integer;
begin
  if auth.uid() is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  v_current:=public.read_catalogue_collection_management_review(p_collection_id);
  if v_current->'collection'->>'publication_status' is distinct from 'published'
    or v_current->'collection'->>'verification_status' is distinct from 'verified'
    or v_current->'collection'->>'verified_at' is null
    or v_current->'collection'->>'verified_by' is null then
    raise exception 'Only verified published collections can have their checklist revised.';
  end if;
  select * into v_revision from public.catalogue_collection_revisions
    where collection_id=p_collection_id order by revision_number desc limit 1;
  if not found then raise exception 'This collection has no recorded checklist revision.'; end if;
  select coalesce(array_agg(l.activity_id order by l.position,l.activity_id),array[]::uuid[]),
    count(*)::integer,(count(*) filter(where a.publication_status='published'))::integer,
    count(distinct l.position)::integer,min(l.position),max(l.position)
    into v_ids,v_count,v_available,v_positions,v_min,v_max
    from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id
    where l.collection_id=p_collection_id;
  if v_ids is distinct from v_revision.activity_ids or v_count=0 or v_available<>v_count
    or v_positions<>v_count or v_min<>1 or v_max<>v_count then
    raise exception 'The published checklist does not match its recorded revision.';
  end if;
  v_proposed_ids:=coalesce(p_activity_ids,v_ids);
  if coalesce(array_ndims(v_proposed_ids),1)<>1 or cardinality(v_proposed_ids) not between 1 and 500 then
    raise exception 'Provide an ordered list of 1 to 500 experiences.';
  end if;
  if array_position(v_proposed_ids,null::uuid) is not null
    or (select count(distinct x) from unnest(v_proposed_ids) as u(x))<>cardinality(v_proposed_ids) then
    raise exception 'Collection experiences must be unique, valid IDs.';
  end if;
  select count(*)::integer,coalesce(jsonb_agg(to_jsonb(a) order by u.ordinality),'[]'::jsonb)
    into v_count,v_proposed
    from unnest(v_proposed_ids) with ordinality as u(activity_id,ordinality)
    join public.activities a on a.id=u.activity_id and a.publication_status='published';
  if v_count<>cardinality(v_proposed_ids) then
    raise exception 'Only existing published experiences can be included.';
  end if;
  return v_current||jsonb_build_object('revision',to_jsonb(v_revision),
    'proposed_activity_ids',to_jsonb(v_proposed_ids),'proposed_activities',v_proposed);
end;
$review$;
revoke all on function public.read_catalogue_collection_revision_review(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.read_catalogue_collection_revision_review(uuid,uuid[]) to authenticated;

create function public.revise_published_catalogue_collection(
  p_collection_id uuid,p_expected jsonb,p_activity_ids uuid[],p_reason text
) returns jsonb
language plpgsql security definer set search_path=''
as $revise$
declare
  v_user_id uuid:=auth.uid();
  v_reason text:=btrim(regexp_replace(coalesce(p_reason,''),'^[[:space:]]+|[[:space:]]+$','','g'));
  v_old public.catalogue_collections%rowtype;
  v_new public.catalogue_collections%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_ids uuid[];
  v_revision integer;
  v_requested uuid[];
begin
  if v_user_id is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if p_collection_id is null or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'Review the proposed checklist before publishing a revision.';
  end if;
  if length(v_reason) not between 1 and 500 then
    raise exception 'Provide a collection change reason of 1 to 500 characters.';
  end if;
  if p_activity_ids is null or coalesce(array_ndims(p_activity_ids),1)<>1
    or cardinality(p_activity_ids) not between 1 and 500 then
    raise exception 'Provide an ordered list of 1 to 500 experiences.';
  end if;
  if array_position(p_activity_ids,null::uuid) is not null
    or (select count(distinct x) from unnest(p_activity_ids) as u(x))<>cardinality(p_activity_ids) then
    raise exception 'Collection experiences must be unique, valid IDs.';
  end if;
  -- Normalize array bounds, preserving exactly the proposed order.
  select array_agg(x order by ordinality) into v_requested
    from unnest(p_activity_ids) with ordinality as u(x,ordinality);

  -- Same lock order as draft, activity lifecycle, publication and management.
  -- Confirmation and new saves serialize on the collection row.
  lock table public.catalogue_collections,public.catalogue_collection_activities in share row exclusive mode;
  select * into v_old from public.catalogue_collections where id=p_collection_id for update;
  if not found or v_old.publication_status<>'published' or v_old.verification_status<>'verified'
    or v_old.verified_at is null or v_old.verified_by is null then
    raise exception 'Only verified published collections can have their checklist revised.';
  end if;
  perform a.id from public.activities a
    where a.id=any(v_requested) or exists(
      select 1 from public.catalogue_collection_activities l where l.collection_id=p_collection_id and l.activity_id=a.id)
    order by a.id for share;
  v_before:=public.read_catalogue_collection_revision_review(p_collection_id,v_requested);
  if p_expected is distinct from v_before then
    raise exception 'The collection or proposed experiences changed. Refresh and review before continuing.';
  end if;
  select activity_ids,revision_number into strict v_ids,v_revision
    from public.catalogue_collection_revisions where collection_id=p_collection_id order by revision_number desc limit 1;
  if v_ids=v_requested then raise exception 'No checklist changes to publish.'; end if;

  -- Only current membership changes, never canonical activities or member rows.
  -- Retained links keep their original added_at; changed positions are updated.
  delete from public.catalogue_collection_activities l where l.collection_id=p_collection_id and not(l.activity_id=any(v_requested));
  insert into public.catalogue_collection_activities as l(collection_id,activity_id,position)
    select p_collection_id,x,ordinality::integer from unnest(v_requested) with ordinality as u(x,ordinality)
  on conflict(collection_id,activity_id) do update set position=excluded.position
    where l.position is distinct from excluded.position;
  insert into public.catalogue_collection_revisions(collection_id,revision_number,activity_ids,recorded_by,source,reason)
    values(p_collection_id,v_revision+1,v_requested,v_user_id,'editorial',v_reason);
  update public.catalogue_collections set updated_at=clock_timestamp()
    where id=p_collection_id returning * into strict v_new;
  if (to_jsonb(v_old)-'updated_at') is distinct from (to_jsonb(v_new)-'updated_at') then
    raise exception 'Revision attempted to change protected collection details.';
  end if;

  -- Read back the exact ordered version before committing; the preceding
  -- immutable revision plus this new row form the checklist audit history.
  v_after:=public.read_catalogue_collection_revision_review(p_collection_id,v_requested);
  if (v_after->'revision'->>'revision_number')::integer is distinct from v_revision+1
    or v_after->'revision'->'activity_ids' is distinct from to_jsonb(v_requested) then
    raise exception 'The revised checklist could not be verified.';
  end if;
  return jsonb_build_object('success',true,'snapshot',v_after,'revision_number',v_revision+1);
end;
$revise$;
revoke all on function public.revise_published_catalogue_collection(uuid,jsonb,uuid[],text) from public,anon,authenticated;
grant execute on function public.revise_published_catalogue_collection(uuid,jsonb,uuid[],text) to authenticated;

do $guard$
declare t text; r text;
begin
  foreach t in array array['public.catalogue_collections','public.catalogue_collection_activities',
    'public.catalogue_collection_revisions','public.user_collection_revision_achievements',
    'public.catalogue_collection_edits'] loop
    if not exists(select 1 from pg_class c where c.oid=to_regclass(t) and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls)))) then
      raise exception 'Expected protected collection RLS/owner foundation is missing: %',t;
    end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,t,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege(r,t,'INSERT,UPDATE') then
        raise exception 'Unexpected collection client write privileges: %, %',r,t;
      end if;
    end loop;
  end loop;
  if exists(select 1 from public.catalogue_collections c
    left join lateral (select activity_ids from public.catalogue_collection_revisions where collection_id=c.id
      order by revision_number desc limit 1) r on true
    where c.publication_status='published' and r.activity_ids is distinct from coalesce(
      (select array_agg(l.activity_id order by l.position,l.activity_id) from public.catalogue_collection_activities l where l.collection_id=c.id),array[]::uuid[]))
    or to_regprocedure('public.read_member_collection_revisions(uuid[])') is null
    or to_regprocedure('public.confirm_collection_revision_completion(uuid,integer)') is null
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collections'::regclass and tgname='collection_record_initial_revision' and tgenabled<>'D')
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collection_activities'::regclass and tgname='catalogue_collection_link_availability' and tgenabled<>'D')
    or has_function_privilege('anon','public.read_catalogue_collection_revision_review(uuid,uuid[])','EXECUTE')
    or has_function_privilege('anon','public.revise_published_catalogue_collection(uuid,jsonb,uuid[],text)','EXECUTE')
    or not has_function_privilege('authenticated','public.read_catalogue_collection_revision_review(uuid,uuid[])','EXECUTE')
    or not has_function_privilege('authenticated','public.revise_published_catalogue_collection(uuid,jsonb,uuid[],text)','EXECUTE') then
    raise exception 'Expected current revision or protected workflow boundary is missing.';
  end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
