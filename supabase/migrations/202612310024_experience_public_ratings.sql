-- STC: explicitly opted-in experience ratings and canonical aggregate read model.
-- No journal, reward, experience, collection, or member rows are rewritten.
-- This is NOT a written-review or business-ownership workflow.
begin;

create table public.experience_public_ratings (
  user_id uuid not null,
  activity_id uuid not null,
  rating integer not null check(rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id,activity_id),
  -- A contribution belongs to a currently recorded completion, not a journal
  -- field. Returning/undoing a completion removes its public contribution.
  foreign key(user_id,activity_id) references public.completions(user_id,activity_id) on delete cascade
);
create index experience_public_ratings_activity_idx on public.experience_public_ratings(activity_id);

-- Reserved for a future verified business/authorized editorial workflow.
-- No settings are populated now and no client has direct read/write access.
-- Missing row means the aggregate is visible. Hide the entire aggregate,
-- never select individual ratings or delete a member's contribution.
create table public.experience_rating_display_settings (
  activity_id uuid primary key references public.activities(id) on delete restrict,
  ratings_visible boolean not null default true
);
alter table public.experience_public_ratings enable row level security;
alter table public.experience_rating_display_settings enable row level security;
revoke all on public.experience_public_ratings,public.experience_rating_display_settings from public,anon,authenticated;
grant select on public.experience_public_ratings to authenticated;
create policy "Members can read their own public rating contributions"
  on public.experience_public_ratings for select to authenticated using(auth.uid()=user_id);

-- Null explicitly withdraws a rating (including one on an archived activity).
-- A valid numeric rating inserts or replaces the caller's contribution.
-- Raw contributions are never exposed to other users, even catalogue admins.
create function public.save_public_experience_rating(p_activity_id uuid,p_rating integer)
returns jsonb
language plpgsql security definer set search_path=''
as $save$
declare
  v_user_id uuid:=auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode='42501',message='You must be signed in to contribute a rating.';
  end if;
  if p_activity_id is null then raise exception 'Choose an experience to rate.'; end if;
  if p_rating is not null and p_rating not between 1 and 5 then
    raise exception 'Choose a rating from 1 to 5 stars.';
  end if;
  if p_rating is not null then
    perform 1 from public.activities where id=p_activity_id and publication_status='published' for share;
    if not found then raise exception 'Only published experiences can receive a public rating.'; end if;
  end if;
  -- Serialize against undo/return-to-list and concurrent rating changes.
  -- Withdrawal is idempotent even if completion was already removed.
  perform 1 from public.completions where user_id=v_user_id and activity_id=p_activity_id for update;
  if p_rating is not null and not found then
    raise exception 'Complete this experience before contributing a public rating.';
  end if;
  if p_rating is null then
    delete from public.experience_public_ratings where user_id=v_user_id and activity_id=p_activity_id;
  else
    insert into public.experience_public_ratings as r(user_id,activity_id,rating)
    values(v_user_id,p_activity_id,p_rating)
    on conflict(user_id,activity_id) do update set rating=excluded.rating,updated_at=clock_timestamp()
      where r.rating is distinct from excluded.rating;
  end if;
  return jsonb_build_object('success',true,'activity_id',p_activity_id,'rating',p_rating);
end;
$save$;
revoke all on function public.save_public_experience_rating(uuid,integer) from public,anon,authenticated;
grant execute on function public.save_public_experience_rating(uuid,integer) to authenticated;

-- Only aggregate opted-in scores, never personal journal ratings or raw
-- reviewer identities. Published activities only; hidden aggregates return
-- null count AND average so no hidden score can be inferred from a count.
create function public.read_experience_rating_summaries(p_activity_ids uuid[])
returns table(activity_id uuid,ratings_visible boolean,rating_count bigint,average_rating numeric)
language plpgsql stable security definer set search_path=''
as $read$
begin
  if auth.uid() is null then
    raise exception using errcode='42501',message='You must be signed in to view experience ratings.';
  end if;
  if p_activity_ids is null or coalesce(array_ndims(p_activity_ids),1)<>1 or cardinality(p_activity_ids)>100 then
    raise exception 'Provide up to 100 experience IDs.';
  end if;
  if array_position(p_activity_ids,null::uuid) is not null
    or (select count(distinct x) from unnest(p_activity_ids) as u(x))<>cardinality(p_activity_ids) then
    raise exception 'Provide unique, valid experience IDs.';
  end if;
  return query
    select a.id,coalesce(s.ratings_visible,true),
      case when coalesce(s.ratings_visible,true) then count(r.rating) else null::bigint end,
      case when coalesce(s.ratings_visible,true) then round(avg(r.rating),1) else null::numeric end
    from public.activities a
      left join public.experience_rating_display_settings s on s.activity_id=a.id
      left join public.experience_public_ratings r on r.activity_id=a.id
    where a.id=any(p_activity_ids) and a.publication_status='published'
    group by a.id,s.ratings_visible
    order by a.id;
end;
$read$;
revoke all on function public.read_experience_rating_summaries(uuid[]) from public,anon,authenticated;
grant execute on function public.read_experience_rating_summaries(uuid[]) to authenticated;

do $guard$
declare t text; r text;
begin
  foreach t in array array['public.experience_public_ratings','public.experience_rating_display_settings'] loop
    if not exists(select 1 from pg_class c where c.oid=to_regclass(t) and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls)))) then
      raise exception 'Expected protected rating RLS/owner foundation missing: %',t;
    end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,t,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege(r,t,'INSERT,UPDATE') then
        raise exception 'Unexpected rating client write privileges: %, %',r,t;
      end if;
    end loop;
    if has_any_column_privilege('anon',t,'SELECT') then raise exception 'Unexpected anonymous rating read: %',t; end if;
  end loop;
  if has_any_column_privilege('authenticated','public.experience_rating_display_settings','SELECT')
    or not has_table_privilege('authenticated','public.experience_public_ratings','SELECT')
    or has_function_privilege('anon','public.save_public_experience_rating(uuid,integer)','EXECUTE')
    or has_function_privilege('anon','public.read_experience_rating_summaries(uuid[])','EXECUTE')
    or not has_function_privilege('authenticated','public.save_public_experience_rating(uuid,integer)','EXECUTE')
    or not has_function_privilege('authenticated','public.read_experience_rating_summaries(uuid[])','EXECUTE')
    or not exists(select 1 from pg_class where oid='public.completions'::regclass and relrowsecurity)
    or to_regprocedure('public.return_experience_to_list(uuid)') is null
    or to_regprocedure('public.undo_experience_completion(uuid)') is null
    or exists(select 1 from public.experience_public_ratings)
    or exists(select 1 from public.experience_rating_display_settings) then
    raise exception 'Rating foundation permission or zero-backfill boundary missing.';
  end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
