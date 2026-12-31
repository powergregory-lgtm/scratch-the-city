-- Archive and restore published experience availability without deleting identity/history.
-- Retain official selection; current city progress counts only published official items.
-- Do not silently shrink a published collection: block archive until the collection is handled.
begin;

-- Reuse the private audited correction log. Existing records are untouched.
create function public.apply_catalogue_lifecycle_action(
  p_activity_id uuid,p_action text,p_expected jsonb,p_reason text
) returns jsonb
language plpgsql security definer set search_path=''
as $lifecycle$
declare
  v_user_id uuid:=auth.uid();
  v_old public.activities%rowtype;
  v_new public.activities%rowtype;
  v_expected jsonb;
  v_reason text:=btrim(coalesce(p_reason,''));
  v_edit_id uuid;
  v_constraint text;
begin
  if v_user_id is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if p_action is null or p_action not in ('archive','restore') then
    raise exception 'Unknown catalogue lifecycle action.';
  end if;
  if p_activity_id is null or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'Review the current experience before changing availability.';
  end if;
  if length(v_reason) not between 1 and 500 or v_reason !~ '[^[:space:]]' then
    raise exception 'Provide an availability change reason of 1 to 500 characters.';
  end if;
  -- Same lock order as the controlled collection publication script.
  -- Prevent a collection publication/link changing between the guard and archive.
  lock table public.catalogue_collections,public.catalogue_collection_activities in share row exclusive mode;
  select * into v_old from public.activities where id=p_activity_id for update;
  if not found then raise exception 'This catalogue experience is not available.'; end if;
  v_expected:=jsonb_build_object(
    'city_id',v_old.city_id,'title',v_old.title,'description',v_old.description,
    'category',v_old.category,'estimated_minutes',v_old.estimated_minutes,
    'address',v_old.address,'website_url',v_old.website_url,'image_url',v_old.image_url,
    'publication_status',v_old.publication_status,'verification_status',v_old.verification_status,
    'is_official_city_list',v_old.is_official_city_list
  );
  if p_expected is distinct from v_expected then
    raise exception 'This experience has changed. Refresh and review it before continuing.';
  end if;
  if p_action='archive' then
    if v_old.publication_status<>'published' then
      raise exception 'Only published experiences can be archived here.';
    end if;
    if exists(select 1 from public.catalogue_collection_activities l
      join public.catalogue_collections c on c.id=l.collection_id
      where l.activity_id=p_activity_id and c.publication_status='published') then
      raise exception 'This experience belongs to a published collection. Update that collection deliberately before archiving.';
    end if;
    update public.activities set publication_status='archived'
      where id=p_activity_id returning * into strict v_new;
  else
    if v_old.publication_status<>'archived' then
      raise exception 'Only archived experiences can be restored here.';
    end if;
    if v_old.verification_status='rejected' or
      (v_old.verification_status='verified' and (v_old.verified_at is null or v_old.verified_by is null)) then
      raise exception 'This experience requires a separate verification review before restoration.';
    end if;
    if length(btrim(regexp_replace(v_old.title,'[[:space:]]+',' ','g')))=0 then
      raise exception 'This archived experience needs a valid title before restoration.';
    end if;
    -- Restoring the original ID is intentional; no duplicate/merge or new item.
    -- The unique published-title index is the final guard, including concurrent publication.
    begin
      update public.activities set publication_status='published'
        where id=p_activity_id returning * into strict v_new;
    exception when unique_violation then
      get stacked diagnostics v_constraint=constraint_name;
      if v_constraint='activities_published_city_title_key' then
        raise exception 'A published experience already has this title in the same city. Review the duplicate before restoring.';
      end if;
      raise;
    end;
  end if;
  if (to_jsonb(v_new)-'publication_status') is distinct from (to_jsonb(v_old)-'publication_status') then
    raise exception 'Availability change attempted to modify protected experience fields.';
  end if;
  insert into public.catalogue_activity_edits(activity_id,edited_by,reason,before_content,after_content)
    values(p_activity_id,v_user_id,v_reason,to_jsonb(v_old),to_jsonb(v_new)) returning id into v_edit_id;
  return jsonb_build_object('success',true,'activity',to_jsonb(v_new),'edit_id',v_edit_id);
end;
$lifecycle$;
revoke all on function public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text) to authenticated;

-- Uphold the same collection invariant when a future admin changes links or
-- publishes a collection. Draft/archived collections can retain archived references.
create function public.guard_published_collection_link()
returns trigger language plpgsql security definer set search_path=''
as $link$
declare v_status text;
begin
  select publication_status into v_status from public.catalogue_collections
    where id=new.collection_id for share;
  if v_status='published' then
    perform 1 from public.activities where id=new.activity_id and publication_status='published' for share;
    if not found then raise exception using errcode='23514',message='A published collection can only link published experiences.'; end if;
  end if;
  return new;
end;
$link$;
create trigger catalogue_collection_link_availability
  before insert or update of collection_id,activity_id on public.catalogue_collection_activities
  for each row execute function public.guard_published_collection_link();
revoke all on function public.guard_published_collection_link() from public,anon,authenticated;

create function public.guard_collection_publication_links()
returns trigger language plpgsql security definer set search_path=''
as $collection$
begin
  if new.publication_status='published' and old.publication_status is distinct from new.publication_status then
    -- Lock referenced activity rows in stable order until publication commits.
    perform a.id from public.activities a
      join public.catalogue_collection_activities l on l.activity_id=a.id
      where l.collection_id=new.id order by a.id for share of a;
    if exists(select 1 from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id
      where l.collection_id=new.id and a.publication_status<>'published') then
      raise exception using errcode='23514',message='Resolve unavailable experiences before publishing this collection.';
    end if;
  end if;
  return new;
end;
$collection$;
create trigger catalogue_collection_publication_availability
  before update of publication_status on public.catalogue_collections
  for each row execute function public.guard_collection_publication_links();
revoke all on function public.guard_collection_publication_links() from public,anon,authenticated;

do $check$
begin
  if exists(select 1 from public.catalogue_collection_activities l
      join public.catalogue_collections c on c.id=l.collection_id
      join public.activities a on a.id=l.activity_id
      where c.publication_status='published' and a.publication_status<>'published') then
    raise exception 'Resolve existing published collections with unavailable experiences before enabling archive.';
  end if;
  if not exists(select 1 from pg_class c where c.oid='public.activities'::regclass
      and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles r
         where r.rolname=current_user and (r.rolsuper or r.rolbypassrls))))
    or not exists(select 1 from pg_index where indexrelid=to_regclass('public.activities_published_city_title_key') and indisunique and indisvalid)
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='activities'
      and policyname='Client catalogue updates must remain private drafts' and permissive='RESTRICTIVE')
    or not exists(select 1 from pg_class c where c.oid='public.catalogue_activity_edits'::regclass and c.relrowsecurity)
    or has_table_privilege('authenticated','public.catalogue_activity_edits','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('anon','public.catalogue_activity_edits','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_function_privilege('anon','public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text)','EXECUTE')
    or has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE')
    or has_table_privilege('anon','public.activities','DELETE,TRUNCATE') then
    raise exception 'Expected protected catalogue foundation is missing or permissions changed.';
  end if;
end;
$check$;

notify pgrst,'reload schema';
commit;
