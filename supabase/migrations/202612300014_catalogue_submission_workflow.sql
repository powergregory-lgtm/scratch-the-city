-- STC member suggestion review workflow. Apply only after isolated regression
-- and main read-only preflight/backup. No existing rows are rewritten.
begin;

-- Refuse an unexpected deployment role or an incomplete editorial foundation.
do $check$
begin
  if to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') is null
    or to_regclass('public.activities_published_city_title_key') is null then
    raise exception 'Deploy the catalogue editorial workflow first.';
  end if;
  if not exists(select 1 from pg_catalog.pg_class c
      where c.oid='public.catalogue_submissions'::regclass and c.relrowsecurity and not c.relforcerowsecurity
        and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_catalog.pg_roles r
          where r.rolname=current_user and (r.rolsuper or r.rolbypassrls))))
    or not exists(select 1 from pg_catalog.pg_class c
      where c.oid='public.activities'::regclass and c.relrowsecurity and not c.relforcerowsecurity
        and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_catalog.pg_roles r
          where r.rolname=current_user and (r.rolsuper or r.rolbypassrls)))) then
    raise exception 'Run as the authorized project owner with catalogue RLS enabled.';
  end if;
end;
$check$;

alter table public.catalogue_submissions
  drop constraint catalogue_submissions_status_check,
  add constraint catalogue_submissions_status_check
    check(status in ('pending','under_review','changes_requested','approved','declined','withdrawn'));

-- Keep the existing owner/admin SELECT policy. All client mutations are now
-- mediated by the two RPCs; even admins cannot directly forge an outcome.
revoke insert, update, delete, truncate on public.catalogue_submissions from public, anon, authenticated;
create policy "Client submission inserts must use workflow"
  on public.catalogue_submissions as restrictive for insert to anon, authenticated with check(false);
create policy "Client submission updates must use workflow"
  on public.catalogue_submissions as restrictive for update to anon, authenticated using(false) with check(false);
create policy "Clients cannot delete submissions"
  on public.catalogue_submissions as restrictive for delete to anon, authenticated using(false);

-- Existing trigger stays attached. RPCs execute as the authorized owner and
-- validate every transition. Direct client writes are denied independently
-- by grants, restrictive RLS, and this trigger. Wall-clock timestamp is the
-- optimistic review/edit token, including successive writes in one transaction.
create or replace function public.guard_catalogue_submission_fields()
returns trigger language plpgsql set search_path='' as $guard$
begin
  if current_user in ('anon','authenticated') then
    raise exception 'Use the catalogue submission workflow.';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$guard$;

-- Suggestions only in this first member composer. Contributor full entries
-- remain an explicit later feature, not self-grantable by a client.
create function public.save_catalogue_suggestion(
  p_city_id uuid, p_title text, p_description text, p_website_url text,
  p_submission_id uuid default null, p_expected_updated_at timestamptz default null
)
returns jsonb language plpgsql security definer set search_path='' as $member$
declare
  v_user uuid := auth.uid();
  v_row public.catalogue_submissions%rowtype;
  v_title text := btrim(regexp_replace(coalesce(p_title,''),'[[:space:]]+',' ','g'));
  v_description text := nullif(btrim(coalesce(p_description,'')),'');
  v_website text := nullif(btrim(coalesce(p_website_url,'')),'');
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to suggest an experience.'; end if;
  if char_length(v_title)<1 or char_length(v_title)>160 or coalesce(char_length(v_description),0)>4000
    or coalesce(char_length(v_website),0)>1000
    or (v_website is not null and v_website !~* '^https?://[^[:space:]]+$') then
    raise exception 'Enter a title (1–160 characters), optional details (up to 4000) and an optional http/https website.';
  end if;
  if p_city_id is null or not exists(select 1 from public.cities where id=p_city_id) then
    raise exception 'Choose an existing catalogue city.';
  end if;
  -- Serialize member requests to avoid duplicate active suggestions from
  -- the same account; different members may suggest the same real place.
  perform pg_advisory_xact_lock(hashtextextended('stc-suggestion:'||v_user::text,0));
  if p_submission_id is not null then
    select * into v_row from public.catalogue_submissions
      where id=p_submission_id and submitter_id=v_user for update;
    if not found then raise exception 'This suggestion is not available.'; end if;
    if v_row.updated_at is distinct from p_expected_updated_at then
      raise exception 'This suggestion has changed. Refresh before editing.';
    end if;
    if v_row.submission_type<>'suggestion' or v_row.status not in ('pending','changes_requested') then
      raise exception 'Only pending suggestions or suggestions returned for changes may be edited.';
    end if;
  elsif p_expected_updated_at is not null then
    raise exception 'Unexpected edit token for a new suggestion.';
  end if;
  if exists(select 1 from public.catalogue_submissions s
    where s.submitter_id=v_user and s.city_id=p_city_id
      and s.status in ('pending','under_review','changes_requested')
      and s.id is distinct from p_submission_id
      and lower(btrim(regexp_replace(normalize(s.proposed_title,NFKC),'[[:space:]]+',' ','g')))
          = lower(btrim(regexp_replace(normalize(v_title,NFKC),'[[:space:]]+',' ','g')))) then
    raise exception 'You already have an active suggestion with this title in this city.';
  end if;
  if p_submission_id is null then
    insert into public.catalogue_submissions(submitter_id,submission_type,city_id,proposed_title,proposed_description,proposed_website_url)
      values(v_user,'suggestion',p_city_id,v_title,v_description,v_website) returning * into v_row;
  else
    update public.catalogue_submissions
      set city_id=p_city_id,proposed_title=v_title,proposed_description=v_description,
        proposed_website_url=v_website,status='pending',
        reviewer_id=null,reviewed_at=null,review_notes=null,resulting_activity_id=null
      where id=p_submission_id returning * into v_row;
  end if;
  return jsonb_build_object('success',true,'submission',to_jsonb(v_row));
end;
$member$;

-- Review requires a fresh version of the specific suggestion and an
-- administrator other than the submitter. Approval is NOT verification,
-- publication, official membership, or automatic addition to anyone's list.
create function public.review_catalogue_submission(
  p_submission_id uuid, p_expected_updated_at timestamptz, p_action text,
  p_review_notes text default null, p_existing_activity_id uuid default null,
  p_expected_activity_title text default null
)
returns jsonb language plpgsql security definer set search_path='' as $review$
declare
  v_user uuid := auth.uid();
  v_row public.catalogue_submissions%rowtype;
  v_activity public.activities%rowtype;
  v_notes text := nullif(btrim(coalesce(p_review_notes,'')),'');
  v_result uuid;
  v_status text;
begin
  if v_user is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  select * into v_row from public.catalogue_submissions where id=p_submission_id for update;
  if not found then raise exception 'This submission is not available.'; end if;
  if v_row.submitter_id=v_user then raise exception 'You cannot review your own submission.'; end if;
  if v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'This submission has changed. Refresh and review it again.';
  end if;
  if v_row.status not in ('pending','under_review') then
    raise exception 'Only submissions awaiting review can be reviewed.';
  end if;
  if coalesce(char_length(v_notes),0)>4000 then raise exception 'Review notes must be at most 4000 characters.'; end if;
  if p_action is distinct from 'approve_existing' and (p_existing_activity_id is not null or p_expected_activity_title is not null) then
    raise exception 'An existing experience may only be specified when linking an approval.';
  end if;

  case p_action
    when 'request_changes' then
      if v_notes is null then raise exception 'Explain what needs to change.'; end if;
      v_status:='changes_requested';
    when 'decline' then
      if v_notes is null then raise exception 'Explain why the suggestion was declined.'; end if;
      v_status:='declined';
    when 'approve_existing' then
      select * into v_activity from public.activities where id=p_existing_activity_id for share;
      if not found or v_activity.city_id<>v_row.city_id
        or v_activity.publication_status not in ('draft','published')
        or v_activity.title is distinct from p_expected_activity_title then
        raise exception 'Choose a current draft or published experience in the same city.';
      end if;
      v_result:=v_activity.id;
      v_status:='approved';
    when 'approve_draft' then
      if length(btrim(regexp_replace(v_row.proposed_title,'[[:space:]]+',' ','g')))=0 then
        raise exception 'A valid experience title is required.';
      end if;
      -- Short table lock serializes canonical-match checks with other activity
      -- writes, including another approval or an editor creating a draft.
      lock table public.activities in share row exclusive mode;
      if exists(select 1 from public.activities a where a.city_id=v_row.city_id
        and lower(btrim(regexp_replace(normalize(a.title,NFKC),'[[:space:]]+',' ','g')))
            = lower(btrim(regexp_replace(normalize(v_row.proposed_title,NFKC),'[[:space:]]+',' ','g')))) then
        raise exception 'An experience with this title already exists in this city. Review the existing entry instead.';
      end if;
      insert into public.activities(city_id,title,description,category,image_url,address,website_url,estimated_minutes,
        publication_status,verification_status,is_official_city_list,verified_at,verified_by)
      values(v_row.city_id,v_row.proposed_title,v_row.proposed_description,v_row.proposed_category,
        v_row.proposed_image_url,v_row.proposed_address,v_row.proposed_website_url,v_row.proposed_estimated_minutes,
        'draft','unverified',false,null,null) returning id into v_result;
      v_status:='approved';
    else raise exception 'Unknown submission review action.';
  end case;
  update public.catalogue_submissions set status=v_status,reviewer_id=v_user,reviewed_at=clock_timestamp(),
    review_notes=v_notes,resulting_activity_id=v_result where id=p_submission_id returning * into v_row;
  return jsonb_build_object('success',true,'submission',to_jsonb(v_row));
end;
$review$;

revoke all on function public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz) from public,anon,authenticated;
revoke all on function public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz) to authenticated;
grant execute on function public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text) to authenticated;

do $check$
begin
  if has_table_privilege('anon','public.catalogue_submissions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE,DELETE,TRUNCATE')
    or not has_table_privilege('authenticated','public.catalogue_submissions','SELECT')
    or has_function_privilege('anon','public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)','EXECUTE')
    or has_function_privilege('anon','public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)','EXECUTE')
    or not has_function_privilege('authenticated','public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)','EXECUTE') then
    raise exception 'Unexpected submission workflow client privileges.';
  end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
