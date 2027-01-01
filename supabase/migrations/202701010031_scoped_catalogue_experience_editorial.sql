-- 031: geographic authority for experiences only. Other workflows remain global.
begin;
lock table public.activities,public.catalogue_activity_edits in share row exclusive mode;
do $guard$
begin
  if to_regprocedure('public.has_catalogue_city_scope(uuid)') is null
    or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure) is distinct from '7d8962b8834821dc27897ed66bcfedca'
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='32a3445ff2a9b56b3eca92efac735295')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.edit_published_catalogue_activity(uuid,jsonb,jsonb,text)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='2a353dc4e13889f953c29acdcfe94c93')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='392b1dc4508ef070dcd0d3225218191c')
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='activities' and policyname='Client catalogue updates must remain private drafts' and permissive='RESTRICTIVE')
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='activities' and policyname='Client catalogue inserts must be private drafts' and permissive='RESTRICTIVE')
    or not exists(select 1 from pg_index where indexrelid=to_regclass('public.activities_published_city_title_key') and indisunique and indisvalid)
  then raise exception 'Unexpected editorial foundation. Stop and inspect.'; end if;
end;
$guard$;

-- Mutation authorization uses a row lock on an active assignment, serializing
-- it with revocation. A committed revocation denies subsequent operations.
-- Country registry and city membership remain owner-managed.
create function public.lock_catalogue_city_scope(p_city_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $lock$
declare v_id uuid;
begin
  if auth.uid() is null then return false; end if;
  if public.is_catalogue_admin() then return exists(select 1 from public.cities where id=p_city_id); end if;
  select s.id into v_id from public.catalogue_admin_scopes s
    join public.cities c on c.id=p_city_id
    join public.catalogue_countries k on k.name=c.country
    where s.user_id=auth.uid() and s.revoked_at is null
    and ((s.scope_type='city' and s.city_id=c.id) or (s.scope_type='country' and s.country_id=k.id))
    order by s.id limit 1 for share of s;
  return v_id is not null;
end;
$lock$;
revoke all on function public.lock_catalogue_city_scope(uuid) from public,anon,authenticated;
grant execute on function public.lock_catalogue_city_scope(uuid) to authenticated;

create policy "Scoped administrators can read assigned experiences" on public.activities for select to authenticated using(public.has_catalogue_city_scope(city_id));
create policy "Scoped administrators can create assigned drafts" on public.activities for insert to authenticated with check(public.has_catalogue_city_scope(city_id));
create policy "Scoped administrators can update assigned drafts" on public.activities for update to authenticated using(public.has_catalogue_city_scope(city_id)) with check(public.has_catalogue_city_scope(city_id));
create policy "Scoped administrators can read assigned edit history" on public.catalogue_activity_edits for select to authenticated
using(exists(select 1 from public.activities a where a.id=activity_id and public.has_catalogue_city_scope(a.city_id)));

-- Direct draft writes are still restricted by stage 013. Invoker trigger
-- preserves original global/owner workflow and prevents scoped identity moves.
create function public.guard_scoped_catalogue_draft_write()
returns trigger language plpgsql security invoker set search_path='' as $guard$
begin
  if current_user='authenticated' and not public.is_catalogue_admin() then
    if tg_op='UPDATE' then
      if new.city_id is distinct from old.city_id or new.id is distinct from old.id or new.created_at is distinct from old.created_at then
        raise exception using errcode='42501',message='Scoped administrators cannot move or replace experience identity.';
      end if;
    end if;
    if not public.lock_catalogue_city_scope(new.city_id) then
      raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
    end if;
  end if;
  return new;
end;
$guard$;
revoke all on function public.guard_scoped_catalogue_draft_write() from public,anon,authenticated;
create trigger scoped_catalogue_draft_write before insert or update on public.activities
for each row execute function public.guard_scoped_catalogue_draft_write();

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
  if v_user_id is null or (not public.is_catalogue_admin() and not exists(
    select 1 from public.catalogue_admin_scopes s where s.user_id=v_user_id and s.revoked_at is null)) then
    raise exception using errcode='42501', message='Catalogue administrator access is required.';
  end if;
  if p_activity_id is null or p_expected is null or jsonb_typeof(p_expected)<>'object' then
    raise exception 'Review the current experience before applying an editorial action.';
  end if;

  -- Serialize changes to the same experience and reject a stale review.
  select * into v_row from public.activities where id=p_activity_id
    and public.has_catalogue_city_scope(city_id) for update;
  if not public.is_catalogue_admin() and (not found or not public.lock_catalogue_city_scope(v_row.city_id)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
  end if;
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

create or replace function public.edit_published_catalogue_activity(
  p_activity_id uuid,p_expected jsonb,p_values jsonb,p_reason text
) returns jsonb
language plpgsql security definer set search_path=''
as $edit$
declare
  v_user_id uuid:=auth.uid();
  v_old public.activities%rowtype;
  v_new public.activities%rowtype;
  v_expected jsonb;
  v_title text;
  v_description text;
  v_category text;
  v_address text;
  v_website text;
  v_minutes integer;
  v_reason text:=btrim(coalesce(p_reason,''));
  v_edit_id uuid;
  v_constraint text;
  v_key text;
  v_fields text[]:=array['title','description','category','address','website_url','estimated_minutes'];
begin
  if v_user_id is null or (not public.is_catalogue_admin() and not exists(
    select 1 from public.catalogue_admin_scopes s where s.user_id=v_user_id and s.revoked_at is null)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if p_activity_id is null or jsonb_typeof(p_expected) is distinct from 'object'
    or jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'Review the current experience and its proposed corrections.';
  end if;
  -- Accept exactly six editable fields. Do not accept a city, identity, image,
  -- verification, publication, membership, timestamp, or other privileged field.
  if not (p_values ?& v_fields) or (p_values-v_fields)<>'{}'::jsonb then
    raise exception 'Only published experience details may be edited.';
  end if;
  if jsonb_typeof(p_values->'title') is distinct from 'string' then
    raise exception 'Enter a valid experience title.';
  end if;
  foreach v_key in array array['description','category','address','website_url'] loop
    if jsonb_typeof(p_values->v_key) not in ('string','null') then
      raise exception 'Optional details must be text or null.';
    end if;
  end loop;
  v_title:=btrim(regexp_replace(p_values->>'title','[[:space:]]+',' ','g'));
  v_description:=nullif(btrim(p_values->>'description'),'');
  v_category:=nullif(btrim(p_values->>'category'),'');
  v_address:=nullif(btrim(p_values->>'address'),'');
  v_website:=nullif(btrim(p_values->>'website_url'),'');
  if length(v_title) not between 1 and 160
     or length(coalesce(v_description,''))>4000 or length(coalesce(v_address,''))>240
     or length(coalesce(v_website,''))>1000 or length(coalesce(v_category,''))>100 then
    raise exception 'One or more experience details is missing or too long.';
  end if;
  if length(v_reason) not between 1 and 500 or v_reason !~ '[^[:space:]]' then
    raise exception 'Provide an edit reason of 1 to 500 characters.';
  end if;
  if jsonb_typeof(p_values->'estimated_minutes')<>'null' then
    if jsonb_typeof(p_values->'estimated_minutes')<>'number' or
       (p_values->>'estimated_minutes') !~ '^[0-9]{1,5}$' then
      raise exception 'Duration must be a whole number of minutes or null.';
    end if;
    v_minutes:=(p_values->>'estimated_minutes')::integer;
    if v_minutes not between 1 and 10080 then raise exception 'Duration must be between 1 and 10,080 minutes.'; end if;
  end if;
  if v_website is not null and v_website !~* '^https?://[^[:space:]/?#@]+([/?#][^[:space:]]*)?$' then
    raise exception 'Enter an HTTP or HTTPS website without embedded credentials.';
  end if;

  -- Lock the original identity. Reject stale details or editorial state.
  select * into v_old from public.activities where id=p_activity_id
    and public.has_catalogue_city_scope(city_id) for update;
  if not public.is_catalogue_admin() and (not found or not public.lock_catalogue_city_scope(v_old.city_id)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
  end if;
  if not found or v_old.publication_status<>'published' then
    raise exception 'Only an existing published experience can be corrected here.';
  end if;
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
  if v_category is not null and v_category is distinct from v_old.category
     and v_category not in ('Adventure','Culture','Food & Drink','Iconic View','Neighbourhood','Outdoors') then
    raise exception 'Choose an existing catalogue category.';
  end if;
  if row(v_title,v_description,v_category,v_address,v_website,v_minutes)
       is not distinct from row(v_old.title,v_old.description,v_old.category,v_old.address,v_old.website_url,v_old.estimated_minutes) then
    raise exception 'No published experience details have changed.';
  end if;
  -- The existing partial unique index is the final concurrent duplicate guard.
  begin
    update public.activities set title=v_title,description=v_description,category=v_category,
      address=v_address,website_url=v_website,estimated_minutes=v_minutes
      where id=p_activity_id returning * into strict v_new;
  exception when unique_violation then
    get stacked diagnostics v_constraint=constraint_name;
    if v_constraint='activities_published_city_title_key' then
      raise exception 'A published experience already has this title in the same city.';
    end if;
    raise;
  end;
  -- Fail closed if another database trigger unexpectedly attempts to change identity/state.
  if (to_jsonb(v_new)-v_fields) is distinct from (to_jsonb(v_old)-v_fields) then
    raise exception 'Correction attempted to change protected experience fields.';
  end if;
  insert into public.catalogue_activity_edits(activity_id,edited_by,reason,before_content,after_content)
    values(p_activity_id,v_user_id,v_reason,to_jsonb(v_old),to_jsonb(v_new)) returning id into v_edit_id;
  return jsonb_build_object('success',true,'activity',to_jsonb(v_new),'edit_id',v_edit_id);
end;
$edit$;

create or replace function public.apply_catalogue_lifecycle_action(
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
  if v_user_id is null or (not public.is_catalogue_admin() and not exists(
    select 1 from public.catalogue_admin_scopes s where s.user_id=v_user_id and s.revoked_at is null)) then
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
  select * into v_old from public.activities where id=p_activity_id
    and public.has_catalogue_city_scope(city_id) for update;
  if not public.is_catalogue_admin() and (not found or not public.lock_catalogue_city_scope(v_old.city_id)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
  end if;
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

-- CREATE OR REPLACE preserves original routine ACLs and owners.
do $check$
begin
  if exists(select 1 from (values('public.apply_catalogue_editorial_action(uuid,text,jsonb)'::regprocedure),
    ('public.edit_published_catalogue_activity(uuid,jsonb,jsonb,text)'::regprocedure),
    ('public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text)'::regprocedure)) v(oid)
    where has_function_privilege('anon',v.oid,'EXECUTE') or not has_function_privilege('authenticated',v.oid,'EXECUTE'))
    or has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE')
    or has_any_column_privilege('authenticated','public.catalogue_activity_edits','INSERT,UPDATE')
  then raise exception 'Unexpected editorial privileges.'; end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
