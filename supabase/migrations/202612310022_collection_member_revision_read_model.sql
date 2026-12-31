-- STC: narrow member-facing read model for reviewed collection versions.
-- No checklist edits, achievements or existing data are changed.
begin;

create function public.read_member_collection_revisions(p_collection_ids uuid[])
returns table(collection_id uuid,revision_number integer,publication_status text,activity_ids uuid[])
language plpgsql stable security definer set search_path=''
as $read$
declare v_user_id uuid:=auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode='42501',message='Sign in to view collection revisions.';
  end if;
  if p_collection_ids is null or coalesce(array_ndims(p_collection_ids),1)<>1 or cardinality(p_collection_ids)>100 then
    raise exception 'Provide up to 100 collection IDs.';
  end if;
  if array_position(p_collection_ids,null::uuid) is not null or
    (select count(distinct id) from unnest(p_collection_ids) as u(id))<>cardinality(p_collection_ids) then
    raise exception 'Provide unique, valid collection IDs.';
  end if;
  -- Current public checklist only. For an archived collection that this member
  -- saved, return its revision number but not the now-private checklist.
  -- Historical exact evidence is independently owner-readable on achievements.
  -- Never expose editorial reasons, reviewer identity, or private drafts here,
  -- even when the caller is also a catalogue administrator.
  return query
    select c.id,r.revision_number,c.publication_status,
      case when c.publication_status='published' then r.activity_ids else null::uuid[] end
    from public.catalogue_collections c
    join lateral (
      select rv.revision_number,rv.activity_ids
      from public.catalogue_collection_revisions rv
      where rv.collection_id=c.id order by rv.revision_number desc limit 1
    ) r on true
    where c.id=any(p_collection_ids) and (
      c.publication_status='published' or (
        c.publication_status='archived' and exists(
          select 1 from public.user_saved_collections s where s.collection_id=c.id and s.user_id=v_user_id
        )
      )
    )
    order by c.id;
end;
$read$;
revoke all on function public.read_member_collection_revisions(uuid[]) from public,anon,authenticated;
grant execute on function public.read_member_collection_revisions(uuid[]) to authenticated;

do $guard$
begin
  if not exists(select 1 from pg_class where oid='public.catalogue_collection_revisions'::regclass
    and relrowsecurity and not relforcerowsecurity)
    or not exists(select 1 from pg_class where oid='public.user_collection_revision_achievements'::regclass
    and relrowsecurity and not relforcerowsecurity)
    or exists(select 1 from public.catalogue_collections c left join lateral (
      select rv.activity_ids from public.catalogue_collection_revisions rv where rv.collection_id=c.id
        order by rv.revision_number desc limit 1
    ) r on true where c.publication_status='published'
      and r.activity_ids is distinct from coalesce((select array_agg(l.activity_id order by l.position,l.activity_id)
        from public.catalogue_collection_activities l where l.collection_id=c.id),array[]::uuid[]))
    or has_function_privilege('anon','public.read_member_collection_revisions(uuid[])','EXECUTE')
    or not has_function_privilege('authenticated','public.read_member_collection_revisions(uuid[])','EXECUTE')
    or not has_function_privilege('authenticated','public.confirm_collection_revision_completion(uuid,integer)','EXECUTE')
    then raise exception 'Expected protected collection revision foundation is missing or inconsistent.'; end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
