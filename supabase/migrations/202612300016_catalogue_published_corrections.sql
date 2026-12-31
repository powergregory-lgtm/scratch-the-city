-- Correct published catalogue details in place; never replace the experience ID.
-- Same real-world experience and city only. Other editorial actions stay separate.
begin;

create table public.catalogue_activity_edits (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id) on delete restrict,
  edited_by uuid references auth.users(id) on delete set null,
  edited_at timestamptz not null default now(),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  before_content jsonb not null check (jsonb_typeof(before_content)='object'),
  after_content jsonb not null check (jsonb_typeof(after_content)='object')
);
create index catalogue_activity_edits_activity_idx on public.catalogue_activity_edits(activity_id,edited_at desc,id);
alter table public.catalogue_activity_edits enable row level security;
revoke all on table public.catalogue_activity_edits from public,anon,authenticated;
grant select on table public.catalogue_activity_edits to authenticated;
create policy "Catalogue administrators can read activity edit history"
  on public.catalogue_activity_edits for select to authenticated using (public.is_catalogue_admin());

create function public.edit_published_catalogue_activity(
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
  if v_user_id is null or not public.is_catalogue_admin() then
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
  select * into v_old from public.activities where id=p_activity_id for update;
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

revoke all on function public.edit_published_catalogue_activity(uuid,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.edit_published_catalogue_activity(uuid,jsonb,jsonb,text) to authenticated;

do $check$
begin
  if not exists(select 1 from pg_class c where c.oid='public.activities'::regclass
    and c.relrowsecurity and not c.relforcerowsecurity
    and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles r
      where r.rolname=current_user and (r.rolsuper or r.rolbypassrls))))
    or not exists(select 1 from pg_index i where i.indexrelid=to_regclass('public.activities_published_city_title_key') and i.indisunique and i.indisvalid)
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='activities'
      and policyname='Client catalogue updates must remain private drafts' and permissive='RESTRICTIVE' and cmd='UPDATE')
    then raise exception 'Expected protected catalogue foundation is missing.'; end if;
  if has_table_privilege('anon','public.catalogue_activity_edits','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.catalogue_activity_edits','INSERT,UPDATE,DELETE,TRUNCATE')
    or not has_table_privilege('authenticated','public.catalogue_activity_edits','SELECT')
    or has_function_privilege('anon','public.edit_published_catalogue_activity(uuid,jsonb,jsonb,text)','EXECUTE')
    or has_table_privilege('anon','public.activities','DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE')
    then raise exception 'Unexpected catalogue client privileges.'; end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
