-- STC: owner-controlled withdrawal and reversible dismissal; explicit approval route.
-- Apply only after disposable regression, read-only preflight and verified private backup.
-- No existing row values rewritten, no widened client grants, no catalogue deletions.
begin;

do $check$
begin
  if current_user in ('anon','authenticated') or not exists(
      select 1 from pg_class c where c.oid='public.catalogue_submissions'::regclass
        and c.relrowsecurity and not c.relforcerowsecurity
        and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles r
          where r.rolname=current_user and (r.rolsuper or r.rolbypassrls)))) then
    raise exception 'Run as the authorized database owner with submission RLS enabled.';
  end if;
  if not exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)')
      and p.prosecdef and md5(replace(p.prosrc,chr(13)||chr(10),chr(10)))='2354d42334024477ff2c6d32ae357fca' and has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE'))
    or to_regprocedure('public.save_catalogue_experience_proposal(uuid,text,text,text,text,text,integer,uuid,timestamptz)') is null
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_submissions'::regclass and tgname='catalogue_submission_notify' and tgenabled='O' and not tgisinternal)
    or not exists(select 1 from pg_trigger where tgrelid='public.catalogue_submissions'::regclass and tgname='catalogue_submissions_guard_fields' and tgenabled='O' and not tgisinternal)
    or not exists(select 1 from pg_index where indexrelid=to_regclass('public.activities_published_city_title_key') and indisunique and indisvalid)
    or has_table_privilege('anon','public.catalogue_submissions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('anon','public.catalogue_submissions','SELECT,INSERT,UPDATE')
    or has_table_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE')
    or not has_table_privilege('authenticated','public.catalogue_submissions','SELECT') then
    raise exception 'Unexpected submission workflow or permissions; review the preflight.';
  end if;
end;
$check$;

-- Null means historical/unknown route, NOT necessarily a linked approval.
-- Dismissal is a personal display preference; administrators retain the record.
alter table public.catalogue_submissions
  add column approval_action text,
  add column dismissed_at timestamptz,
  add constraint catalogue_submissions_approval_action_check check (
    approval_action is null or (status='approved' and approval_action in ('approve_existing','approve_draft'))),
  add constraint catalogue_submissions_dismissed_at_check check (
    dismissed_at is null or status in ('declined','withdrawn'));

-- Retain the exact existing review body and privileges except recording its
-- already-validated approval action on future approvals.
create or replace function public.review_catalogue_submission(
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
    review_notes=v_notes,resulting_activity_id=v_result,
    approval_action=case when v_status='approved' then p_action else null end
    where id=p_submission_id returning * into v_row;
  return jsonb_build_object('success',true,'submission',to_jsonb(v_row));
end;
$review$;

create function public.manage_own_catalogue_submission(
  p_submission_id uuid, p_expected_updated_at timestamptz, p_action text
)
returns jsonb language plpgsql security definer set search_path=''
as $member$
declare
  v_user uuid:=auth.uid();
  v_row public.catalogue_submissions%rowtype;
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to manage your submission.'; end if;
  -- Same lock order as save_catalogue_suggestion to serialize withdrawal with
  -- concurrent edits/new suggestions. Review also takes the specific row lock.
  perform pg_advisory_xact_lock(hashtextextended('stc-suggestion:'||v_user::text,0));
  select * into v_row from public.catalogue_submissions
    where id=p_submission_id and submitter_id=v_user for update;
  if not found then raise exception 'This submission is not available.'; end if;
  if p_expected_updated_at is null or v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'This submission has changed. Refresh before managing it.';
  end if;

  case p_action
    when 'withdraw' then
      if v_row.status not in ('pending','under_review','changes_requested') or v_row.resulting_activity_id is not null then
        raise exception 'Only unresolved submissions can be withdrawn.';
      end if;
      -- Keep original details, feedback, reviewer and notifications. The
      -- existing notification trigger intentionally ignores withdrawal.
      update public.catalogue_submissions set status='withdrawn'
        where id=v_row.id returning * into v_row;
    when 'dismiss' then
      if v_row.status not in ('declined','withdrawn') or v_row.dismissed_at is not null then
        raise exception 'Only visible declined or withdrawn submissions can be dismissed.';
      end if;
      update public.catalogue_submissions set dismissed_at=clock_timestamp()
        where id=v_row.id returning * into v_row;
    when 'restore' then
      if v_row.status not in ('declined','withdrawn') or v_row.dismissed_at is null then
        raise exception 'Only dismissed submissions can be restored.';
      end if;
      update public.catalogue_submissions set dismissed_at=null
        where id=v_row.id returning * into v_row;
    else raise exception 'Unknown submission action.';
  end case;
  return jsonb_build_object('success',true,'submission',to_jsonb(v_row));
end;
$member$;

revoke all on function public.manage_own_catalogue_submission(uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.manage_own_catalogue_submission(uuid,timestamptz,text) to authenticated;

do $check$
begin
  if has_function_privilege('anon','public.manage_own_catalogue_submission(uuid,timestamptz,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.manage_own_catalogue_submission(uuid,timestamptz,text)','EXECUTE')
    or has_function_privilege('anon','public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)','EXECUTE')
    or has_table_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE') then
    raise exception 'Unexpected submission management client privileges.';
  end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
