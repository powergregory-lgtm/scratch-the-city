-- STC: audited published-collection corrections and reversible availability.
-- No existing data is rewritten. Never change a published checklist here.
begin;

create table public.catalogue_collection_edits (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.catalogue_collections(id) on delete restrict,
  edited_by uuid references auth.users(id) on delete set null,
  edited_at timestamptz not null default now(),
  action text not null check(action in ('edit_details','archive','restore')),
  reason text not null check(length(reason) between 1 and 500 and reason ~ '[^[:space:]]'),
  before_content jsonb not null,
  after_content jsonb not null,
  checklist jsonb not null check(jsonb_typeof(checklist)='array')
);
create index catalogue_collection_edits_collection_idx
  on public.catalogue_collection_edits(collection_id,edited_at desc,id);
alter table public.catalogue_collection_edits enable row level security;
revoke all on public.catalogue_collection_edits from public,anon,authenticated;
grant select on public.catalogue_collection_edits to authenticated;
create policy "Catalogue administrators can read collection audit"
  on public.catalogue_collection_edits for select to authenticated
  using (public.is_catalogue_admin());

create function public.read_catalogue_collection_management_review(p_collection_id uuid)
returns jsonb
language plpgsql stable security definer set search_path=''
as $read$
declare v_snapshot jsonb;
begin
  if auth.uid() is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  select jsonb_build_object('collection',to_jsonb(c),'links',coalesce((
    select jsonb_agg(to_jsonb(l)||jsonb_build_object('activity',to_jsonb(a))
      order by l.position,l.activity_id)
    from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id
    where l.collection_id=c.id),'[]'::jsonb))
  into v_snapshot from public.catalogue_collections c
  where c.id=p_collection_id and c.publication_status in ('published','archived');
  if v_snapshot is null then raise exception 'Only published or archived collections can be managed here.'; end if;
  return v_snapshot;
end;
$read$;
revoke all on function public.read_catalogue_collection_management_review(uuid) from public,anon,authenticated;
grant execute on function public.read_catalogue_collection_management_review(uuid) to authenticated;

create function public.manage_catalogue_collection(
  p_collection_id uuid,p_action text,p_expected jsonb,p_values jsonb,p_reason text
) returns jsonb
language plpgsql security definer set search_path=''
as $manage$
declare
  v_user_id uuid:=auth.uid();
  v_old public.catalogue_collections%rowtype;
  v_new public.catalogue_collections%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_edit_id uuid;
  v_reason text:=btrim(regexp_replace(coalesce(p_reason,''),'^[[:space:]]+|[[:space:]]+$','','g'));
  v_title text;
  v_description text;
  v_category text;
  v_title_key text;
  v_total integer;
  v_available integer;
  v_positions integer;
  v_min integer;
  v_max integer;
  v_allowed text[];
begin
  if v_user_id is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if p_action is null or p_action not in ('edit_details','archive','restore') then
    raise exception 'Unknown collection management action.';
  end if;
  if p_collection_id is null or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'Review the current collection before continuing.';
  end if;
  if length(v_reason) not between 1 and 500 then
    raise exception 'Provide a collection change reason of 1 to 500 characters.';
  end if;
  -- Match the lock order of existing draft, publication and experience lifecycle workflows.
  lock table public.catalogue_collections,public.catalogue_collection_activities in share row exclusive mode;
  select * into v_old from public.catalogue_collections where id=p_collection_id for update;
  if not found or v_old.publication_status not in ('published','archived') then
    raise exception 'Only published or archived collections can be managed here.';
  end if;
  perform a.id from public.activities a join public.catalogue_collection_activities l on l.activity_id=a.id
    where l.collection_id=p_collection_id order by a.id for share of a;
  v_before:=public.read_catalogue_collection_management_review(p_collection_id);
  if p_expected is distinct from v_before then
    raise exception 'This collection or its experiences changed. Refresh and review before continuing.';
  end if;

  if p_action='edit_details' then
    if v_old.publication_status<>'published' then
      raise exception 'Only published collection details can be corrected here.';
    end if;
    if jsonb_typeof(p_values) is distinct from 'object'
      or not (p_values ?& array['title','description','category'])
      or (p_values-array['title','description','category'])<>'{}'::jsonb
      or jsonb_typeof(p_values->'title') is distinct from 'string'
      or jsonb_typeof(p_values->'description') not in ('null','string')
      or jsonb_typeof(p_values->'category') not in ('null','string') then
      raise exception 'Only title, description and category may be corrected.';
    end if;
    v_title:=btrim(regexp_replace(normalize(p_values->>'title', NFKC),'[[:space:]]+',' ','g'));
    v_description:=nullif(btrim(p_values->>'description'),'');
    v_category:=nullif(btrim(regexp_replace(p_values->>'category','[[:space:]]+',' ','g')),'');
    if length(v_title) not between 1 and 160 or length(v_description)>4000 or length(v_category)>80 then
      raise exception 'Use a title of 1 to 160 characters, description up to 4000 and category up to 80.';
    end if;
    if row(v_title,v_description,v_category) is not distinct from row(v_old.title,v_old.description,v_old.category) then
      raise exception 'No collection details have changed.';
    end if;
  else
    if p_values is not null then raise exception 'Availability actions cannot change collection details.'; end if;
    if p_action='archive' and v_old.publication_status<>'published' then
      raise exception 'Only published collections can be archived.';
    end if;
    if p_action='restore' and v_old.publication_status<>'archived' then
      raise exception 'Only archived collections can be restored.';
    end if;
    v_title:=v_old.title;
  end if;

  -- Use the same normalized title boundary as the private draft/editorial workflow.
  -- Archival is permitted even if a legacy title or checklist needs repair.
  if p_action<>'archive' then
    v_title_key:=lower(btrim(regexp_replace(normalize(v_title, NFKC),'[[:space:]]+',' ','g')));
    if v_title_key='' or exists(select 1 from public.catalogue_collections c where c.id<>p_collection_id
      and lower(btrim(regexp_replace(normalize(c.title, NFKC),'[[:space:]]+',' ','g')))=v_title_key) then
      raise exception 'Resolve the missing or duplicate collection title before continuing.';
    end if;
  end if;

  if p_action='edit_details' then
    update public.catalogue_collections set title=v_title,description=v_description,category=v_category,
      updated_at=clock_timestamp() where id=p_collection_id returning * into strict v_new;
    v_allowed:=array['title','description','category','updated_at'];
  elsif p_action='archive' then
    update public.catalogue_collections set publication_status='archived',updated_at=clock_timestamp()
      where id=p_collection_id returning * into strict v_new;
    v_allowed:=array['publication_status','updated_at'];
  else
    -- Legacy published/unverified collections may return as unverified; no
    -- implicit verification, and never restore a rejected or incomplete review.
    if v_old.verification_status='rejected'
      or (v_old.verification_status='verified' and (v_old.verified_at is null or v_old.verified_by is null))
      or (v_old.verification_status='unverified' and (v_old.verified_at is not null or v_old.verified_by is not null)) then
      raise exception 'This collection requires a separate verification review before restoration.';
    end if;
    select count(*)::integer,(count(*) filter(where a.publication_status='published'))::integer,
      count(distinct l.position)::integer,min(l.position),max(l.position)
    into v_total,v_available,v_positions,v_min,v_max
    from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id
    where l.collection_id=p_collection_id;
    if v_total=0 then raise exception 'A restored collection must contain at least one published experience.'; end if;
    if v_available<>v_total then raise exception 'Every collection experience must be published before restoration.'; end if;
    if v_positions<>v_total or v_min<>1 or v_max<>v_total then
      raise exception 'Collection positions must be unique and consecutive starting at one.';
    end if;
    update public.catalogue_collections set publication_status='published',updated_at=clock_timestamp()
      where id=p_collection_id returning * into strict v_new;
    v_allowed:=array['publication_status','updated_at'];
  end if;

  if (to_jsonb(v_old)-v_allowed) is distinct from (to_jsonb(v_new)-v_allowed) then
    raise exception 'Management action attempted to change protected collection details.';
  end if;
  v_after:=public.read_catalogue_collection_management_review(p_collection_id);
  if v_after->'links' is distinct from v_before->'links' then
    raise exception 'Management action attempted to change protected checklist membership.';
  end if;
  insert into public.catalogue_collection_edits(collection_id,edited_by,action,reason,before_content,after_content,checklist)
  values(p_collection_id,v_user_id,p_action,v_reason,to_jsonb(v_old),to_jsonb(v_new),
     coalesce((select jsonb_agg(e.item-'activity' order by e.ordinality)
       from jsonb_array_elements(v_before->'links') with ordinality as e(item,ordinality)),'[]'::jsonb))
  returning id into v_edit_id;
  return jsonb_build_object('success',true,'snapshot',v_after,'edit_id',v_edit_id);
end;
$manage$;
revoke all on function public.manage_catalogue_collection(uuid,text,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.manage_catalogue_collection(uuid,text,jsonb,jsonb,text) to authenticated;

-- Serialize new saves against archive/restore on the collection row. Existing
-- saved/earned rows are untouched; confirmation already locks this row.
create function public.guard_save_published_catalogue_collection()
returns trigger language plpgsql security definer set search_path=''
as $save$
begin
  perform 1 from public.catalogue_collections
    where id=new.collection_id and publication_status='published' for share;
  if not found then
    raise exception using errcode='23514',message='Only published collections can be newly saved.';
  end if;
  return new;
end;
$save$;
revoke all on function public.guard_save_published_catalogue_collection() from public,anon,authenticated;
create trigger catalogue_collection_save_availability
  before insert on public.user_saved_collections
  for each row execute function public.guard_save_published_catalogue_collection();

do $guard$
declare t text; r text;
begin
  foreach t in array array['public.catalogue_collections','public.catalogue_collection_activities','public.catalogue_collection_edits'] loop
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
  if (select count(*) from pg_policies where schemaname='public' and tablename in ('catalogue_collections','catalogue_collection_activities')
      and policyname in ('Client collection inserts require workflow','Client collection updates require workflow','Client collection link inserts require workflow','Client collection link updates require workflow','Client collection link deletes require workflow') and permissive='RESTRICTIVE')<>5
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collection_activities'::regclass and tgname='catalogue_collection_link_availability' and tgenabled<>'D')
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_collections'::regclass and tgname='catalogue_collection_publication_availability' and tgenabled<>'D')
    or to_regprocedure('public.apply_catalogue_collection_editorial_action(uuid,text,jsonb)') is null
    or to_regprocedure('public.save_catalogue_collection_draft(uuid,jsonb,text,text,text,uuid[])') is null
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='user_saved_collections' and policyname='Members can save published collections')
    or has_table_privilege('anon','public.catalogue_collection_edits','SELECT')
    or not has_table_privilege('authenticated','public.catalogue_collection_edits','SELECT')
    or has_function_privilege('anon','public.read_catalogue_collection_management_review(uuid)','EXECUTE')
    or has_function_privilege('anon','public.manage_catalogue_collection(uuid,text,jsonb,jsonb,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.read_catalogue_collection_management_review(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.manage_catalogue_collection(uuid,text,jsonb,jsonb,text)','EXECUTE')
    or has_function_privilege('anon','public.guard_save_published_catalogue_collection()','EXECUTE')
    or has_function_privilege('authenticated','public.guard_save_published_catalogue_collection()','EXECUTE') then
    raise exception 'Expected protected collection workflow or audit boundary is missing.';
  end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
