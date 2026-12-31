-- STC editorial workflow: controlled verification, publication, and official membership.
-- Existing published experiences, memories, saves and achievements are not rewritten.
-- The current client draft editor remains compatible. Published/verified rows can
-- only be changed through deliberately authorized workflows, not direct client edits.

begin;

-- Authoritative city-specific normalized title uniqueness for published items.
-- Drafts may coexist while under review. This will fail transactionally if
-- the live catalogue already contains conflicting published titles.
create unique index activities_published_city_title_key
  on public.activities (city_id, (lower(btrim(regexp_replace(normalize(title, NFKC), '[[:space:]]+', ' ', 'g')))))
  where publication_status = 'published';

-- Keep the existing permissive administrator policies, but narrow what a
-- client can do directly. Even an authorized admin must use the RPC to
-- verify, publish or change official membership. The current draft UI sends
-- these exact initial fields and updates only private/unverified drafts.
create policy "Client catalogue inserts must be private drafts"
  on public.activities as restrictive for insert to anon, authenticated
  with check (publication_status='draft' and verification_status='unverified'
    and not is_official_city_list and verified_at is null and verified_by is null);

create policy "Client catalogue updates must remain private drafts"
  on public.activities as restrictive for update to anon, authenticated
  using (publication_status='draft' and verification_status='unverified'
    and not is_official_city_list and verified_at is null and verified_by is null)
  with check (publication_status='draft' and verification_status='unverified'
    and not is_official_city_list and verified_at is null and verified_by is null);

create or replace function public.apply_catalogue_editorial_action(
  p_activity_id uuid, p_action text, p_expected jsonb
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $workflow$
declare
  v_user_id uuid := auth.uid();
  v_row public.activities%rowtype;
  v_expected jsonb;
  v_constraint text;
begin
  if v_user_id is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501', message='Catalogue administrator access is required.';
  end if;
  if p_activity_id is null or p_expected is null or jsonb_typeof(p_expected)<>'object' then
    raise exception 'Review the current experience before applying an editorial action.';
  end if;

  -- Serialize changes to the same experience and reject a stale review.
  select * into v_row from public.activities where id=p_activity_id for update;
  if not found then raise exception 'This catalogue experience is not available.'; end if;
  v_expected := jsonb_build_object(
    'city_id',v_row.city_id,'title',v_row.title,'description',v_row.description,
    'category',v_row.category,'estimated_minutes',v_row.estimated_minutes,
    'address',v_row.address,'website_url',v_row.website_url,'image_url',v_row.image_url,
    'publication_status',v_row.publication_status,'verification_status',v_row.verification_status,
    'is_official_city_list',v_row.is_official_city_list
  );
  if p_expected is distinct from v_expected then
    raise exception 'This experience has changed. Refresh and review it before continuing.';
  end if;

  case p_action
    when 'verify' then
      -- Verification is an explicit human review, not a publication decision.
      -- Existing published/unverified official entries remain official.
      if v_row.publication_status not in ('draft','published') or v_row.verification_status<>'unverified'
        or (v_row.publication_status='draft' and v_row.is_official_city_list)
        or length(btrim(regexp_replace(v_row.title,'[[:space:]]+',' ','g')))=0 then
        raise exception 'Only a valid unverified draft or published experience can be verified.';
      end if;
      update public.activities set verification_status='verified',verified_by=v_user_id,verified_at=now()
        where id=p_activity_id returning * into v_row;

    when 'return_to_review' then
      -- A verified private draft can be unlocked for editing. Do not undo
      -- verification of an already published item through this draft action.
      if v_row.publication_status<>'draft' or v_row.verification_status<>'verified' or v_row.is_official_city_list then
        raise exception 'Only a verified private draft can return to editing.';
      end if;
      update public.activities set verification_status='unverified',verified_by=null,verified_at=null
        where id=p_activity_id returning * into v_row;

    when 'publish' then
      if v_row.publication_status<>'draft' or v_row.verification_status<>'verified'
        or v_row.verified_at is null or v_row.verified_by is null or v_row.is_official_city_list then
        raise exception 'Verify the private draft before publishing it.';
      end if;
      if length(btrim(regexp_replace(v_row.title,'[[:space:]]+',' ','g')))=0 then
        raise exception 'An experience must have a title before publishing.';
      end if;
      -- Publication alone never includes an experience on the official city list.
      -- The unique partial index is the final guard, including concurrent publishers.
      begin
        update public.activities set publication_status='published',is_official_city_list=false
          where id=p_activity_id returning * into v_row;
      exception when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        if v_constraint='activities_published_city_title_key' then
          raise exception 'A published experience already has this title in the same city. Review the existing entry before publishing.';
        end if;
        raise;
      end;

    when 'add_official' then
      if v_row.publication_status<>'published' or v_row.verification_status<>'verified'
        or v_row.verified_at is null or v_row.verified_by is null or v_row.is_official_city_list then
        raise exception 'Only a verified published experience outside the official list can be added.';
      end if;
      update public.activities set is_official_city_list=true
        where id=p_activity_id returning * into v_row;

    when 'remove_official' then
      if v_row.publication_status<>'published' or not v_row.is_official_city_list then
        raise exception 'Only a published official experience can be removed from the city list.';
      end if;
      -- Legacy published/unverified entries can be removed; re-adding requires verification.
      -- Publication, saved history and previously earned city snapshots are untouched.
      update public.activities set is_official_city_list=false
        where id=p_activity_id returning * into v_row;

    else
      raise exception 'Unknown catalogue editorial action.';
  end case;

  return jsonb_build_object('success',true,'activity',to_jsonb(v_row));
end;
$workflow$;

revoke all on function public.apply_catalogue_editorial_action(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.apply_catalogue_editorial_action(uuid,text,jsonb) to authenticated;

-- Refuse rollout if the expected catalogue RLS and hard-removal grant boundary
-- has changed or if the RPC would be anonymously callable.
do $check$
begin
  if not exists(select 1 from pg_catalog.pg_class c
    where c.oid='public.activities'::regclass and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_catalog.pg_roles r
        where r.rolname=current_user and (r.rolsuper or r.rolbypassrls)))) then
    raise exception 'Run the workflow migration as the authorized project owner with activity RLS enabled.';
  end if;
  if has_function_privilege('anon','public.apply_catalogue_editorial_action(uuid,text,jsonb)','EXECUTE')
    or has_table_privilege('anon','public.activities','DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE') then
    raise exception 'Unexpected catalogue client privileges.';
  end if;
end;
$check$;

notify pgrst, 'reload schema';
commit;
