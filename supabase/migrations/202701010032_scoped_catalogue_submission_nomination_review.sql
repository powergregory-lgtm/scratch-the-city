-- 032: scoped submission and nomination review. Notification fanout remains
-- global-only until the next migration. Owner decision notices are unchanged.
begin;
lock table public.catalogue_submissions,public.catalogue_official_nominations,public.catalogue_official_nomination_events in share row exclusive mode;
do $guard$
begin
  if to_regprocedure('public.lock_catalogue_city_scope(uuid)') is null
    or (select md5(replace(prosrc,chr(13)||chr(10),chr(10))) from pg_proc where oid='public.is_catalogue_admin()'::regprocedure) is distinct from '7d8962b8834821dc27897ed66bcfedca'
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='ee3994e86d67172c1193d1453b384819')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.lock_catalogue_city_scope(uuid)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='bbf3f12a70876701b0a736aed2644014')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='9339ff5858aafcba008c948f8c158d89')
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.review_official_nomination(uuid,timestamptz,text,text,jsonb)') and prosecdef and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='0f3b3d47d3e740a2ff0d2fd3f80f9b68')
  then raise exception 'Unexpected scoped review foundation. Stop and inspect.'; end if;
end;
$guard$;

create policy "Scoped administrators can read assigned submissions"
  on public.catalogue_submissions for select to authenticated using(public.has_catalogue_city_scope(city_id));
create policy "Scoped administrators can read assigned nominations"
  on public.catalogue_official_nominations for select to authenticated using(public.has_catalogue_city_scope(city_id));
create policy "Scoped administrators can read assigned nomination history"
  on public.catalogue_official_nomination_events for select to authenticated using(exists(
    select 1 from public.catalogue_official_nominations n
      where n.id=nomination_id and public.has_catalogue_city_scope(n.city_id)
  ));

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
  if v_user is null or (not public.is_catalogue_admin() and not exists(
    select 1 from public.catalogue_admin_scopes s where s.user_id=v_user and s.revoked_at is null)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  select * into v_row from public.catalogue_submissions where id=p_submission_id
    and public.has_catalogue_city_scope(city_id) for update;
  if not public.is_catalogue_admin() and (not found or not public.lock_catalogue_city_scope(v_row.city_id)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
  end if;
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

create or replace function public.review_official_nomination(
  p_nomination_id uuid,p_expected_updated_at timestamptz,p_action text,p_review_notes text,p_expected_activity jsonb default null
)
returns jsonb language plpgsql security definer set search_path=''
as $review$
declare
  v_user uuid:=auth.uid();
  v_activity_id uuid;
  v_activity public.activities%rowtype;
  v_row public.catalogue_official_nominations%rowtype;
  v_notes text:=nullif(btrim(coalesce(p_review_notes,'')),'');
  v_expected jsonb;
  v_result jsonb;
  v_status text;
  v_official_action text;
begin
  if v_user is null or (not public.is_catalogue_admin() and not exists(
    select 1 from public.catalogue_admin_scopes s where s.user_id=v_user and s.revoked_at is null)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if v_notes is null or char_length(v_notes)>2000 or v_notes !~ '[^[:space:]]' then raise exception 'Record a reason for the decision (1–2000 characters).'; end if;
  select activity_id into v_activity_id from public.catalogue_official_nominations where id=p_nomination_id
    and public.has_catalogue_city_scope(city_id);
  if not found and not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
  end if;
  if not found then raise exception 'This nomination is not available.'; end if;
  select * into v_activity from public.activities where id=v_activity_id
    and public.has_catalogue_city_scope(city_id) for update;
  if not found and not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
  end if;
  if not found then raise exception 'This catalogue experience is not available.'; end if;
  select * into v_row from public.catalogue_official_nominations where id=p_nomination_id
    and public.has_catalogue_city_scope(city_id) for update;
  if not public.is_catalogue_admin() and (not found or not public.lock_catalogue_city_scope(v_row.city_id)) then
    raise exception using errcode='42501',message='Catalogue administrator access is required for this city.';
  end if;
  if not found or v_row.activity_id<>v_activity.id or v_row.city_id<>v_activity.city_id then
    raise exception 'The nomination and its canonical city no longer match.';
  end if;
  if v_row.nominator_id=v_user then raise exception 'You cannot review your own nomination.'; end if;
  if p_expected_updated_at is null or v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'This nomination has changed. Refresh and review it again.';
  end if;
  if v_row.status<>'pending' then raise exception 'Only nominations awaiting review can be reviewed.'; end if;
  if p_action is distinct from 'accept' and p_expected_activity is not null then raise exception 'An activity snapshot is only required for acceptance.'; end if;

  case p_action
    when 'request_changes' then v_status:='changes_requested';
    when 'decline' then v_status:='declined';
    when 'accept' then
      v_expected:=jsonb_build_object(
        'city_id',v_activity.city_id,'title',v_activity.title,'description',v_activity.description,
        'category',v_activity.category,'estimated_minutes',v_activity.estimated_minutes,
        'address',v_activity.address,'website_url',v_activity.website_url,'image_url',v_activity.image_url,
        'publication_status',v_activity.publication_status,'verification_status',v_activity.verification_status,
        'is_official_city_list',v_activity.is_official_city_list);
      if p_expected_activity is distinct from v_expected then
        raise exception 'This experience has changed. Refresh and review it before continuing.';
      end if;
      if v_activity.publication_status<>'published' then raise exception 'Only published experiences can receive official recognition.'; end if;
      if v_activity.is_official_city_list then
        -- If an editor independently added it meanwhile, acknowledge the
        -- existing membership without touching the activity or achievements.
        v_official_action:='already_official';
      else
        -- Reuse the existing verifier and official-membership mutation. Never
        -- auto-verify or publish; existing legacy/archived rules stay intact.
        v_result:=public.apply_catalogue_editorial_action(v_activity.id,'add_official',p_expected_activity);
        if v_result->>'success' is distinct from 'true' or
          v_result->'activity'->>'id' is distinct from v_activity.id::text or
          v_result->'activity'->>'is_official_city_list' is distinct from 'true' then
          raise exception 'Official membership was not confirmed.';
        end if;
        v_official_action:='added_official';
      end if;
      v_status:='accepted';
    else raise exception 'Unknown nomination review action.';
  end case;

  update public.catalogue_official_nominations set status=v_status,updated_at=clock_timestamp(),
    reviewer_id=v_user,reviewed_at=clock_timestamp(),review_notes=v_notes,official_action=v_official_action
    where id=v_row.id returning * into v_row;
  insert into public.catalogue_official_nomination_events(nomination_id,actor_id,action,from_status,to_status,note,official_action)
    values(v_row.id,v_user,p_action,'pending',v_status,v_notes,v_official_action);
  return jsonb_build_object('success',true,'nomination',to_jsonb(v_row));
end;
$review$;

-- No new client write privileges. All decisions use the original RPCs.
do $check$
declare t text; f regprocedure;
begin
  foreach t in array array['public.catalogue_submissions','public.catalogue_official_nominations','public.catalogue_official_nomination_events'] loop
    if not exists(select 1 from pg_class where oid=to_regclass(t) and relrowsecurity)
      or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE')
      or has_table_privilege('anon',t,'DELETE,TRUNCATE')
      or has_any_column_privilege('authenticated',t,'INSERT,UPDATE')
      or has_table_privilege('authenticated',t,'DELETE,TRUNCATE')
      or not has_table_privilege('authenticated',t,'SELECT')
    then raise exception 'Unexpected review table privileges.'; end if;
  end loop;
  foreach f in array array['public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)'::regprocedure,'public.review_official_nomination(uuid,timestamptz,text,text,jsonb)'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE') then raise exception 'Unexpected review function privileges.'; end if;
  end loop;
end;
$check$;
notify pgrst,'reload schema';
commit;
