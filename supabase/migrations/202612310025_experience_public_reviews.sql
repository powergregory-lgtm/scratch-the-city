-- STC written public experience reviews: explicit text contribution, separate
-- from private memory and numeric-only rating. No backfill or old row rewrite.
-- Public attribution is intentionally anonymous ("STC member"), with only an
-- is_mine flag for the requester. Reporting/moderation concerns text, not scores.
begin;

create table public.experience_public_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  activity_id uuid not null,
  review_text text not null check (char_length(btrim(review_text)) between 1 and 2000 and review_text=btrim(review_text)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,activity_id),
  foreign key(user_id,activity_id) references public.experience_public_ratings(user_id,activity_id) on delete cascade
);
create index experience_public_reviews_activity_page_idx on public.experience_public_reviews(activity_id,created_at desc,id desc);

-- A report is private and never automatically hides a review. An unresolved
-- reporter/review pair is unique; after resolution the reporter may report again.
create table public.experience_review_reports (
  review_id uuid not null references public.experience_public_reviews(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  category text not null check(category in ('abuse','spam','off_topic','other')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  primary key(review_id,reporter_id)
);
create index experience_review_reports_open_idx on public.experience_review_reports(review_id) where resolved_at is null;

-- A moderation hold survives withdrawing/recreating the rating or completion:
-- an author cannot evade a text moderation decision by deleting and reposting.
-- No review text or numeric rating is stored in this hold.
create table public.experience_review_moderation_holds (
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete restrict,
  hidden_at timestamptz not null default now(),
  hidden_by uuid references auth.users(id) on delete set null,
  reason text not null check(char_length(btrim(reason)) between 1 and 500),
  primary key(user_id,activity_id)
);
create table public.experience_review_moderation_audit (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null,
  activity_id uuid not null,
  action text not null check(action in ('hide','restore','dismiss_reports')),
  reason text not null check(char_length(btrim(reason)) between 1 and 500),
  moderator_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.experience_public_reviews enable row level security;
alter table public.experience_review_reports enable row level security;
alter table public.experience_review_moderation_holds enable row level security;
alter table public.experience_review_moderation_audit enable row level security;
revoke all on public.experience_public_reviews,public.experience_review_reports,
  public.experience_review_moderation_holds,public.experience_review_moderation_audit from public,anon,authenticated;

-- Null withdraws only the written contribution. A non-null contribution needs
-- a current public rating and published, ratings-visible experience.
-- The FK also removes text on rating withdrawal, return to ideas, or undo.
create function public.save_public_experience_review(p_activity_id uuid,p_review_text text)
returns jsonb language plpgsql security definer set search_path=''
as $save$
declare
  v_user uuid:=auth.uid();
  v_text text;
  v_id uuid;
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to contribute a review.'; end if;
  if p_activity_id is null then raise exception 'Choose an experience.'; end if;
  if p_review_text is not null then
    v_text:=btrim(p_review_text);
    if char_length(v_text) not between 1 and 2000 or v_text !~ '[^[:space:]]' then
      raise exception 'Write a review between 1 and 2,000 characters.';
    end if;
    perform 1 from public.activities where id=p_activity_id and publication_status='published' for share;
    if not found or exists(select 1 from public.experience_rating_display_settings where activity_id=p_activity_id and not ratings_visible) then
      raise exception 'Written reviews are not available for this experience.';
    end if;
  end if;
  -- Serialize with rating withdrawal and cascade; no mutation of the score.
  perform 1 from public.experience_public_ratings where user_id=v_user and activity_id=p_activity_id for update;
  if p_review_text is not null and not found then
    raise exception 'Contribute a public rating before writing a review.';
  end if;
  if p_review_text is null then
    delete from public.experience_public_reviews where user_id=v_user and activity_id=p_activity_id;
  else
    insert into public.experience_public_reviews as r(user_id,activity_id,review_text)
      values(v_user,p_activity_id,v_text)
    on conflict(user_id,activity_id) do update set review_text=excluded.review_text,
      updated_at=case when r.review_text is distinct from excluded.review_text then clock_timestamp() else r.updated_at end
    returning id into v_id;
  end if;
  return jsonb_build_object('success',true,'activity_id',p_activity_id,'review_id',v_id,
    'moderation_hidden',exists(select 1 from public.experience_review_moderation_holds where user_id=v_user and activity_id=p_activity_id));
end;
$save$;

-- The requester may read only their own text even if archived, hidden or held.
-- No raw peer rating or author identity is exposed.
create function public.read_my_experience_review(p_activity_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $mine$
declare
  v_user uuid:=auth.uid();
  v_review public.experience_public_reviews%rowtype;
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to view your review.'; end if;
  if p_activity_id is null then raise exception 'Choose an experience.'; end if;
  select * into v_review from public.experience_public_reviews where user_id=v_user and activity_id=p_activity_id;
  return jsonb_build_object('activity_id',p_activity_id,'review_id',v_review.id,'review_text',v_review.review_text,
    'created_at',v_review.created_at,'updated_at',v_review.updated_at,
    'moderation_hidden',exists(select 1 from public.experience_review_moderation_holds where user_id=v_user and activity_id=p_activity_id));
end;
$mine$;

-- Stable, bounded newest-first keyset page. Both cursor parts must be present.
-- Numeric score on an explicitly written review is the current opted-in score.
-- Hidden settings suppress every review (including count/signals from this RPC).
create function public.read_public_experience_reviews(
  p_activity_id uuid,p_limit integer default 20,p_before_created_at timestamptz default null,p_before_review_id uuid default null)
returns table(review_id uuid,rating integer,review_text text,created_at timestamptz,updated_at timestamptz,is_mine boolean)
language plpgsql stable security definer set search_path=''
as $read$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to view experience reviews.'; end if;
  if p_activity_id is null or p_limit is null or p_limit not between 1 and 50 or
    ((p_before_created_at is null)<>(p_before_review_id is null)) then raise exception 'Invalid review page.'; end if;
  return query
    select r.id,s.rating,r.review_text,r.created_at,r.updated_at,r.user_id=v_user
    from public.experience_public_reviews r
    join public.experience_public_ratings s on (s.user_id,s.activity_id)=(r.user_id,r.activity_id)
    join public.activities a on a.id=r.activity_id and a.publication_status='published'
    left join public.experience_rating_display_settings d on d.activity_id=a.id
    where r.activity_id=p_activity_id and coalesce(d.ratings_visible,true)
      and not exists(select 1 from public.experience_review_moderation_holds h where (h.user_id,h.activity_id)=(r.user_id,r.activity_id))
      and (p_before_created_at is null or (r.created_at,r.id)<(p_before_created_at,p_before_review_id))
    order by r.created_at desc,r.id desc limit p_limit;
end;
$read$;

create function public.report_experience_review(p_review_id uuid,p_category text)
returns jsonb language plpgsql security definer set search_path=''
as $report$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to report a review.'; end if;
  if p_review_id is null or p_category is null or p_category not in ('abuse','spam','off_topic','other') then
    raise exception 'Choose a valid report category.';
  end if;
  perform 1 from public.experience_public_reviews r join public.activities a on a.id=r.activity_id
    left join public.experience_rating_display_settings d on d.activity_id=a.id
    where r.id=p_review_id and r.user_id<>v_user and a.publication_status='published' and coalesce(d.ratings_visible,true)
      and not exists(select 1 from public.experience_review_moderation_holds h where (h.user_id,h.activity_id)=(r.user_id,r.activity_id))
    for share of r;
  if not found then raise exception 'This review is not available to report.'; end if;
  insert into public.experience_review_reports as r(review_id,reporter_id,category) values(p_review_id,v_user,p_category)
    on conflict(review_id,reporter_id) do update set category=excluded.category,created_at=clock_timestamp(),resolved_at=null
      where r.resolved_at is not null;
  return jsonb_build_object('success',true,'review_id',p_review_id);
end;
$report$;

-- Only the existing global STC admin may moderate. Scope/ownership is not
-- inferred from an attraction, a business listing, a city or a profile.
-- No private journal, reviewer identity, reporter identity or numeric score
-- in this admin queue. Publicly visible text and report categories only.
create function public.read_experience_review_moderation_queue(p_limit integer default 50,p_offset integer default 0)
returns table(review_id uuid,activity_id uuid,review_text text,updated_at timestamptz,moderation_hidden boolean,
  open_report_count bigint,report_categories jsonb)
language plpgsql stable security definer set search_path=''
as $queue$
begin
  if auth.uid() is null or public.is_catalogue_admin() is not true then
    raise exception using errcode='42501',message='STC administrators only.';
  end if;
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then raise exception 'Invalid moderation page.'; end if;
  return query
    select r.id,r.activity_id,r.review_text,r.updated_at,h.user_id is not null,
      coalesce(q.report_count,0),coalesce(q.categories,'{}'::jsonb)
    from public.experience_public_reviews r
    left join public.experience_review_moderation_holds h on (h.user_id,h.activity_id)=(r.user_id,r.activity_id)
    left join lateral (
      select coalesce(sum(x.n),0)::bigint as report_count,jsonb_object_agg(x.category,x.n) as categories
      from (select rr.category,count(*) n from public.experience_review_reports rr
        where rr.review_id=r.id and rr.resolved_at is null group by rr.category) x
    ) q on true
    where h.user_id is not null or q.report_count>0
    order by q.report_count desc,r.updated_at desc,r.id desc limit p_limit offset p_offset;
end;
$queue$;

-- Hide or restore written text as a whole; never alter the public numeric
-- contribution. Resolving reports without hiding is also audited.
create function public.moderate_experience_review(p_review_id uuid,p_expected_updated_at timestamptz,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $moderate$
declare
  v_admin uuid:=auth.uid();
  v_review public.experience_public_reviews%rowtype;
  v_reason text:=btrim(p_reason);
begin
  if v_admin is null or public.is_catalogue_admin() is not true then raise exception using errcode='42501',message='STC administrators only.'; end if;
  if p_review_id is null or p_expected_updated_at is null or p_action is null or p_action not in ('hide','restore','dismiss_reports')
    or v_reason is null or char_length(v_reason) not between 1 and 500 or v_reason !~ '[^[:space:]]' then
    raise exception 'Choose a moderation action and provide a reason.';
  end if;
  select * into v_review from public.experience_public_reviews where id=p_review_id for update;
  if not found then raise exception 'This review no longer exists.'; end if;
  if v_review.updated_at is distinct from p_expected_updated_at then raise exception 'This review changed. Refresh before moderating.'; end if;
  if p_action='hide' then
    insert into public.experience_review_moderation_holds(user_id,activity_id,hidden_by,reason)
      values(v_review.user_id,v_review.activity_id,v_admin,v_reason)
      on conflict(user_id,activity_id) do nothing;
    if not found then raise exception 'This review is already hidden.'; end if;
  elsif p_action='restore' then
    delete from public.experience_review_moderation_holds where user_id=v_review.user_id and activity_id=v_review.activity_id;
    if not found then raise exception 'This review is not hidden.'; end if;
  else
    if not exists(select 1 from public.experience_review_reports where review_id=p_review_id and resolved_at is null) then
      raise exception 'There are no open reports to resolve.';
    end if;
  end if;
  update public.experience_review_reports set resolved_at=clock_timestamp() where review_id=p_review_id and resolved_at is null;
  insert into public.experience_review_moderation_audit(review_id,activity_id,action,reason,moderator_id)
    values(p_review_id,v_review.activity_id,p_action,v_reason,v_admin);
  return jsonb_build_object('success',true,'review_id',p_review_id,
    'moderation_hidden',exists(select 1 from public.experience_review_moderation_holds where user_id=v_review.user_id and activity_id=v_review.activity_id));
end;
$moderate$;

revoke all on function public.save_public_experience_review(uuid,text),
  public.read_my_experience_review(uuid),public.read_public_experience_reviews(uuid,integer,timestamptz,uuid),
  public.report_experience_review(uuid,text),public.read_experience_review_moderation_queue(integer,integer),
  public.moderate_experience_review(uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.save_public_experience_review(uuid,text),
  public.read_my_experience_review(uuid),public.read_public_experience_reviews(uuid,integer,timestamptz,uuid),
  public.report_experience_review(uuid,text),public.read_experience_review_moderation_queue(integer,integer),
  public.moderate_experience_review(uuid,timestamptz,text,text) to authenticated;

do $guard$
declare t text; r text; f text;
begin
  foreach t in array array['public.experience_public_reviews','public.experience_review_reports',
    'public.experience_review_moderation_holds','public.experience_review_moderation_audit'] loop
    if not exists(select 1 from pg_class where oid=to_regclass(t) and relrowsecurity and not relforcerowsecurity) then
      raise exception 'Expected review RLS missing: %',t;
    end if;
    foreach r in array array['anon','authenticated'] loop
      if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE') or has_table_privilege(r,t,'DELETE,TRUNCATE') then
        raise exception 'Unexpected direct review permissions: % %',r,t;
      end if;
    end loop;
  end loop;
  foreach f in array array['public.save_public_experience_review(uuid,text)','public.read_my_experience_review(uuid)',
    'public.read_public_experience_reviews(uuid,integer,timestamptz,uuid)','public.report_experience_review(uuid,text)',
    'public.read_experience_review_moderation_queue(integer,integer)','public.moderate_experience_review(uuid,timestamptz,text,text)'] loop
    if has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE')
      or not exists(select 1 from pg_proc where oid=to_regprocedure(f) and prosecdef) then
      raise exception 'Unexpected review RPC permission: %',f;
    end if;
  end loop;
  if exists(select 1 from public.experience_public_reviews) or exists(select 1 from public.experience_review_reports)
    or exists(select 1 from public.experience_review_moderation_holds) or exists(select 1 from public.experience_review_moderation_audit) then
    raise exception 'Written review migration must not backfill private data.';
  end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
