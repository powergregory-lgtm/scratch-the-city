-- Official city-list nominations. New private workflow; no existing data backfill.
-- Requires the deployed editorial and submission lifecycle foundations.
begin;
do $check$
begin
  if current_user in ('anon','authenticated') or not exists(select 1 from pg_class c
    where c.oid='public.activities'::regclass and c.relrowsecurity and not c.relforcerowsecurity
    and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles r
      where r.rolname=current_user and (r.rolsuper or r.rolbypassrls)))) then
    raise exception 'Run as the authorized catalogue database owner.';
  end if;
  if not exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)')
      and p.prosecdef and md5(replace(p.prosrc,chr(13)||chr(10),chr(10)))='32a3445ff2a9b56b3eca92efac735295'
      and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE'))
    or to_regprocedure('public.manage_own_catalogue_submission(uuid,timestamptz,text)') is null
    or not exists(select 1 from pg_index where indexrelid=to_regclass('public.activities_published_city_title_key') and indisunique and indisvalid)
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='activities' and policyname='Client catalogue updates must remain private drafts' and permissive='RESTRICTIVE')
    or has_table_privilege('anon','public.activities','DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE') then
    raise exception 'Unexpected editorial foundation. Review the preflight.';
  end if;
end;
$check$;

create table public.catalogue_official_nominations (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id) on delete restrict,
  city_id uuid not null references public.cities(id) on delete restrict,
  activity_title text not null check(length(btrim(activity_title))>0),
  nominator_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check(char_length(btrim(reason)) between 1 and 2000 and reason ~ '[^[:space:]]'),
  status text not null default 'pending' check(status in ('pending','changes_requested','accepted','declined','withdrawn')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_notes text check(review_notes is null or (char_length(btrim(review_notes)) between 1 and 2000 and review_notes ~ '[^[:space:]]')),
  official_action text check(official_action in ('added_official','already_official')),
  constraint official_nomination_decision_check check(
    (status='accepted' and official_action is not null) or (status<>'accepted' and official_action is null)),
  constraint official_nomination_review_check check(
    status not in ('changes_requested','accepted','declined') or (reviewed_at is not null and review_notes is not null))
);
-- A single open request per canonical experience, across every nominator.
-- Resolved requests remain historical; users cannot read other members' reasons.
create unique index catalogue_official_nominations_active_activity_key
  on public.catalogue_official_nominations(activity_id)
  where status in ('pending','changes_requested');
create index catalogue_official_nominations_owner_idx on public.catalogue_official_nominations(nominator_id,created_at desc);
create index catalogue_official_nominations_city_idx on public.catalogue_official_nominations(city_id,status,created_at desc);
create table public.catalogue_official_nomination_events (
  id uuid primary key default gen_random_uuid(),
  nomination_id uuid not null references public.catalogue_official_nominations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check(action in ('submit','edit','resubmit','withdraw','request_changes','decline','accept')),
  from_status text,
  to_status text not null,
  note text,
  official_action text check(official_action in ('added_official','already_official')),
  created_at timestamptz not null default clock_timestamp()
);
create index catalogue_official_nomination_events_nomination_idx on public.catalogue_official_nomination_events(nomination_id,created_at,id);

alter table public.catalogue_official_nominations enable row level security;
alter table public.catalogue_official_nomination_events enable row level security;
revoke all on public.catalogue_official_nominations,public.catalogue_official_nomination_events from public,anon,authenticated;
grant select on public.catalogue_official_nominations,public.catalogue_official_nomination_events to authenticated;
create policy "Read own nominations or global admin queue" on public.catalogue_official_nominations
  for select to authenticated using (nominator_id=(select auth.uid()) or (select public.is_catalogue_admin()));
create policy "Read own nomination history or global admin history" on public.catalogue_official_nomination_events
  for select to authenticated using ((select public.is_catalogue_admin()) or exists(
    select 1 from public.catalogue_official_nominations n where n.id=nomination_id and n.nominator_id=(select auth.uid())));

-- Every existing id is looked up server-side, including the canonical city.
-- All member writes take activity lock then nomination lock, matching review.
create function public.save_official_nomination(
  p_activity_id uuid,p_reason text,p_nomination_id uuid default null,p_expected_updated_at timestamptz default null
)
returns jsonb language plpgsql security definer set search_path=''
as $member$
declare
  v_user uuid:=auth.uid();
  v_reason text:=nullif(btrim(coalesce(p_reason,'')),'');
  v_activity public.activities%rowtype;
  v_row public.catalogue_official_nominations%rowtype;
  v_old_status text;
  v_action text;
  v_constraint text;
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to nominate an experience.'; end if;
  if v_reason is null or char_length(v_reason)>2000 or v_reason !~ '[^[:space:]]' then raise exception 'Explain why the experience deserves official recognition (1–2000 characters).'; end if;
  select * into v_activity from public.activities where id=p_activity_id for share;
  if not found or v_activity.publication_status<>'published' or v_activity.is_official_city_list then
    raise exception 'Only a published experience outside the official city list can be nominated.';
  end if;
  if p_nomination_id is null then
    if p_expected_updated_at is not null then raise exception 'Unexpected nomination edit token.'; end if;
    begin
      insert into public.catalogue_official_nominations(activity_id,city_id,activity_title,nominator_id,reason)
        values(v_activity.id,v_activity.city_id,v_activity.title,v_user,v_reason) returning * into v_row;
    exception when unique_violation then
      get stacked diagnostics v_constraint=constraint_name;
      if v_constraint='catalogue_official_nominations_active_activity_key' then
        raise exception 'This experience already has an active nomination.';
      end if;
      raise;
    end;
    v_action:='submit';
  else
    select * into v_row from public.catalogue_official_nominations
      where id=p_nomination_id and nominator_id=v_user and activity_id=v_activity.id for update;
    if not found then raise exception 'This nomination is not available.'; end if;
    if p_expected_updated_at is null or v_row.updated_at is distinct from p_expected_updated_at then
      raise exception 'This nomination has changed. Refresh before editing.';
    end if;
    if v_row.city_id<>v_activity.city_id or v_row.status not in ('pending','changes_requested') then
      raise exception 'Only active nominations for the same experience can be edited.';
    end if;
    v_old_status:=v_row.status;
    v_action:=case when v_old_status='changes_requested' then 'resubmit' else 'edit' end;
    update public.catalogue_official_nominations set reason=v_reason,status='pending',
      updated_at=clock_timestamp(),reviewer_id=null,reviewed_at=null,review_notes=null
      where id=v_row.id returning * into v_row;
  end if;
  insert into public.catalogue_official_nomination_events(nomination_id,actor_id,action,from_status,to_status,note)
    values(v_row.id,v_user,v_action,v_old_status,v_row.status,v_reason);
  return jsonb_build_object('success',true,'nomination',to_jsonb(v_row));
end;
$member$;

create function public.withdraw_official_nomination(p_nomination_id uuid,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path=''
as $withdraw$
declare
  v_user uuid:=auth.uid();
  v_row public.catalogue_official_nominations%rowtype;
  v_old_status text;
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to withdraw a nomination.'; end if;
  select * into v_row from public.catalogue_official_nominations where id=p_nomination_id and nominator_id=v_user for update;
  if not found then raise exception 'This nomination is not available.'; end if;
  if p_expected_updated_at is null or v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'This nomination has changed. Refresh before withdrawing.';
  end if;
  if v_row.status not in ('pending','changes_requested') then raise exception 'Only active nominations may be withdrawn.'; end if;
  v_old_status:=v_row.status;
  update public.catalogue_official_nominations set status='withdrawn',updated_at=clock_timestamp()
    where id=v_row.id returning * into v_row;
  insert into public.catalogue_official_nomination_events(nomination_id,actor_id,action,from_status,to_status)
    values(v_row.id,v_user,'withdraw',v_old_status,v_row.status);
  return jsonb_build_object('success',true,'nomination',to_jsonb(v_row));
end;
$withdraw$;

-- Current authority is global catalogue admin. City is derived from the
-- activity and checked against the nomination; future scoped authority must
-- replace this global check and extend the underlying editorial RPC securely.
create function public.review_official_nomination(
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
  if v_user is null or not public.is_catalogue_admin() then
    raise exception using errcode='42501',message='Catalogue administrator access is required.';
  end if;
  if v_notes is null or char_length(v_notes)>2000 or v_notes !~ '[^[:space:]]' then raise exception 'Record a reason for the decision (1–2000 characters).'; end if;
  select activity_id into v_activity_id from public.catalogue_official_nominations where id=p_nomination_id;
  if not found then raise exception 'This nomination is not available.'; end if;
  select * into v_activity from public.activities where id=v_activity_id for update;
  if not found then raise exception 'This catalogue experience is not available.'; end if;
  select * into v_row from public.catalogue_official_nominations where id=p_nomination_id for update;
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

revoke all on function public.save_official_nomination(uuid,text,uuid,timestamptz),
  public.withdraw_official_nomination(uuid,timestamptz),
  public.review_official_nomination(uuid,timestamptz,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_official_nomination(uuid,text,uuid,timestamptz),
  public.withdraw_official_nomination(uuid,timestamptz),
  public.review_official_nomination(uuid,timestamptz,text,text,jsonb) to authenticated;
do $check$
declare
  v_table text;
  v_rpc regprocedure;
begin
  foreach v_table in array array['public.catalogue_official_nominations','public.catalogue_official_nomination_events'] loop
    if has_table_privilege('anon',v_table,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or
      has_any_column_privilege('anon',v_table,'SELECT,INSERT,UPDATE') or
      has_table_privilege('authenticated',v_table,'INSERT,UPDATE,DELETE,TRUNCATE') or
      has_any_column_privilege('authenticated',v_table,'INSERT,UPDATE') or
      not has_table_privilege('authenticated',v_table,'SELECT') then
      raise exception 'Unexpected nomination table privileges.';
    end if;
  end loop;
  foreach v_rpc in array array['public.save_official_nomination(uuid,text,uuid,timestamptz)'::regprocedure,
    'public.withdraw_official_nomination(uuid,timestamptz)'::regprocedure,
    'public.review_official_nomination(uuid,timestamptz,text,text,jsonb)'::regprocedure] loop
    if has_function_privilege('anon',v_rpc,'EXECUTE') or not has_function_privilege('authenticated',v_rpc,'EXECUTE') then
      raise exception 'Unexpected nomination RPC privileges.';
    end if;
  end loop;
end;
$check$;
notify pgrst,'reload schema';
commit;
