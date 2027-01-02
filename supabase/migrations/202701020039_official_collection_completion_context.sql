-- Retain eligible collection positions from the moment of a NEW completion.
-- One canonical activity still has exactly one completion and reward. A member
-- can share one earned list context of their choice, independently of later
-- editorial revisions. No historical rows are backfilled or rewritten.
begin;

create table public.completion_collection_list_contexts(
  completion_id uuid not null references public.completions(id) on delete cascade,
  activity_id uuid not null,
  city_id uuid not null,
  city_name text not null,
  country text not null,
  activity_title text not null,
  collection_id uuid not null,
  collection_title text not null,
  revision_number integer not null check(revision_number>0),
  list_number integer not null check(list_number>0),
  captured_at timestamptz not null default clock_timestamp(),
  is_preferred boolean not null default false,
  primary key(completion_id,collection_id)
);
create unique index completion_collection_list_one_preference_idx
  on public.completion_collection_list_contexts(completion_id) where is_preferred;
create table public.community_post_collection_list_contexts(
  post_id uuid primary key references public.community_posts(id) on delete cascade,
  activity_id uuid not null,
  city_id uuid not null,
  city_name text not null,
  country text not null,
  activity_title text not null,
  collection_id uuid not null,
  collection_title text not null,
  revision_number integer not null check(revision_number>0),
  list_number integer not null check(list_number>0),
  captured_at timestamptz not null
);
alter table public.completion_collection_list_contexts enable row level security;
alter table public.community_post_collection_list_contexts enable row level security;
revoke all on public.completion_collection_list_contexts,public.community_post_collection_list_contexts from public,anon,authenticated;
grant select on public.completion_collection_list_contexts,public.community_post_collection_list_contexts to authenticated;
create policy "Visible memories expose their earned collection list contexts"
  on public.completion_collection_list_contexts for select to authenticated
  using(exists(select 1 from public.completions c where c.id=completion_collection_list_contexts.completion_id));
create policy "Visible posts expose their chosen earned collection list context"
  on public.community_post_collection_list_contexts for select to authenticated
  using(exists(select 1 from public.community_posts p where p.id=community_post_collection_list_contexts.post_id));

-- A single MVCC snapshot reads the current PUBLIC collection links and the
-- latest immutable revision. Archived/private collections never qualify.
create function public.capture_completion_collection_list_contexts()
returns trigger language plpgsql security definer set search_path='' as $capture$
begin
  if auth.uid() is distinct from new.user_id then return new; end if;
  insert into public.completion_collection_list_contexts(
    completion_id,activity_id,city_id,city_name,country,activity_title,
    collection_id,collection_title,revision_number,list_number)
  select new.id,a.id,a.city_id,g.name,g.country,a.title,
    c.id,c.title,r.revision_number,l.position
  from public.activities a
  join public.cities g on g.id=a.city_id
  join public.catalogue_collection_activities l on l.activity_id=a.id
  join public.catalogue_collections c on c.id=l.collection_id and c.publication_status='published'
  join lateral (
    select rv.revision_number,rv.activity_ids
    from public.catalogue_collection_revisions rv where rv.collection_id=c.id
    order by rv.revision_number desc limit 1
  ) r on true
  where a.id=new.activity_id and a.publication_status='published'
    and array_position(r.activity_ids,a.id)=l.position;
  return new;
end;
$capture$;
revoke all on function public.capture_completion_collection_list_contexts() from public,anon,authenticated;
create trigger capture_completion_collection_list_contexts
  after insert on public.completions for each row execute function public.capture_completion_collection_list_contexts();

-- Keep complete_experience intact, including its duplicate protection, reward
-- calculation and badges. The optional source collection is validated only
-- against snapshots captured for this very new completion. An obsolete source
-- rejects the transaction (no partial reward or completion). Existing memories
-- never have their preferred context rewritten by a retry.
create function public.complete_experience_with_list_context(p_activity_id uuid,p_preferred_collection_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $complete$
declare v_result jsonb; v_completion_id uuid;
begin
  if auth.uid() is null then raise exception using errcode='42501',message='Sign in to complete an experience.'; end if;
  v_result:=public.complete_experience(p_activity_id);
  if v_result->>'already_completed'='true' or p_preferred_collection_id is null then return v_result; end if;
  v_completion_id:=(v_result->>'completion_id')::uuid;
  update public.completion_collection_list_contexts s set is_preferred=true
    where s.completion_id=v_completion_id and s.collection_id=p_preferred_collection_id
      and s.activity_id=p_activity_id;
  if not found then
    raise exception 'This collection checklist changed. Refresh it before completing this experience.';
  end if;
  return v_result;
end;
$complete$;
revoke all on function public.complete_experience_with_list_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_experience_with_list_context(uuid,uuid) to authenticated;

-- Internal only. Called only for a post just inserted in the SAME transaction.
-- Select exactly one context: requested earned collection/city, or default to
-- the collection entered from, then city, then a deterministic collection.
-- Old memories without evidence remain unnumbered. The city capture trigger
-- from 038 runs earlier alphabetically; replace that copy only for this new
-- post if a collection is chosen. Existing posts are never edited by this API.
create function public.apply_earned_post_list_context(
  p_post_id uuid,p_completion_id uuid,p_context_type text,p_collection_id uuid
) returns void language plpgsql security definer set search_path='' as $choose$
declare
  v_city public.completion_city_list_contexts%rowtype;
  v_collection public.completion_collection_list_contexts%rowtype;
  v_kind text:=p_context_type;
begin
  if v_kind is null or v_kind not in ('default','city','collection')
     or (v_kind='collection') is distinct from (p_collection_id is not null)
  then raise exception 'Choose a valid earned list context.'; end if;
  perform 1 from public.community_posts p
    join public.completions c on c.id=p_completion_id and c.user_id=p.author_id and c.activity_id=p.activity_id
    join public.activities a on a.id=c.activity_id
    where p.id=p_post_id and p.author_id=auth.uid() and p.post_type='completed_experience'
      and p.personal_experience_id is null and (p.city_id is null or p.city_id=a.city_id);
  if not found then
    if v_kind='default' then return; end if;
    raise exception 'An eligible completion is required to share this list context.';
  end if;
  select * into v_city from public.completion_city_list_contexts s where s.completion_id=p_completion_id;
  if v_kind='collection' then
    select * into v_collection from public.completion_collection_list_contexts s
      where s.completion_id=p_completion_id and s.collection_id=p_collection_id;
  elsif v_kind='default' then
    select * into v_collection from public.completion_collection_list_contexts s
      where s.completion_id=p_completion_id
      order by s.is_preferred desc,s.collection_title,s.collection_id limit 1;
    if v_collection.completion_id is not null and (v_collection.is_preferred or v_city.completion_id is null) then
      v_kind:='collection';
    elsif v_city.completion_id is not null then v_kind:='city';
    else return; end if;
  end if;
  if v_kind='collection' then
    if v_collection.completion_id is null then raise exception 'That collection number was not earned on this completion.'; end if;
    delete from public.community_post_city_list_contexts where post_id=p_post_id;
    delete from public.community_post_collection_list_contexts where post_id=p_post_id;
    insert into public.community_post_collection_list_contexts(
      post_id,activity_id,city_id,city_name,country,activity_title,collection_id,collection_title,revision_number,list_number,captured_at)
    values(p_post_id,v_collection.activity_id,v_collection.city_id,v_collection.city_name,v_collection.country,v_collection.activity_title,
      v_collection.collection_id,v_collection.collection_title,v_collection.revision_number,v_collection.list_number,v_collection.captured_at);
  elsif v_kind='city' then
    if v_city.completion_id is null then raise exception 'That city number was not earned on this completion.'; end if;
    delete from public.community_post_collection_list_contexts where post_id=p_post_id;
    insert into public.community_post_city_list_contexts(post_id,activity_id,city_id,city_name,country,activity_title,list_number,captured_at)
    values(p_post_id,v_city.activity_id,v_city.city_id,v_city.city_name,v_city.country,v_city.activity_title,v_city.list_number,v_city.captured_at)
    on conflict(post_id) do nothing;
  end if;
end;
$choose$;
revoke all on function public.apply_earned_post_list_context(uuid,uuid,text,uuid) from public,anon,authenticated;

create function public.capture_community_post_collection_list_context()
returns trigger language plpgsql security definer set search_path='' as $capture$
declare v_completion_id uuid;
begin
  if auth.uid() is distinct from new.author_id or new.post_type is distinct from 'completed_experience'
    or new.activity_id is null or new.personal_experience_id is not null
  then return new; end if;
  select c.id into v_completion_id from public.completions c
    where c.user_id=new.author_id and c.activity_id=new.activity_id;
  if found then perform public.apply_earned_post_list_context(new.id,v_completion_id,'default',null); end if;
  return new;
end;
$capture$;
revoke all on function public.capture_community_post_collection_list_context() from public,anon,authenticated;
create trigger capture_community_post_collection_list_context
  after insert on public.community_posts for each row execute function public.capture_community_post_collection_list_context();

-- For explicit sharing choices, use a narrow insert-only RPC. A valid own
-- completion and current published catalogue reference are mandatory. Never
-- grant clients direct snapshot writes, let them spoof author/title/number,
-- or modify an existing post's context. Lock the completion against undo.
create function public.publish_earned_completion_post(
  p_activity_id uuid,p_body text,p_visibility text,p_image_path text,p_context_type text,p_collection_id uuid
) returns uuid language plpgsql security definer set search_path='' as $publish$
declare v_user uuid:=auth.uid(); v_completion_id uuid; v_city_id uuid; v_title text; v_post_id uuid;
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to share a completion.'; end if;
  if p_context_type is null or p_context_type not in ('default','city','collection')
    or (p_context_type='collection') is distinct from (p_collection_id is not null)
  then raise exception 'Choose a valid earned list context.'; end if;
  if p_body is null or btrim(p_body)='' or p_visibility is null or p_visibility not in ('public','followers','private')
  then raise exception 'Enter your story and a valid sharing option.'; end if;
  -- Parent policies continue to hide posts made by private profiles, even if
  -- the chosen post visibility is public. Preserve existing sharing semantics.
  if p_image_path is not null and (split_part(p_image_path,'/',1)<>v_user::text or position('/' in p_image_path)=0
    or '..'=any(string_to_array(p_image_path,'/')))
  then raise exception 'Choose a photo from your own uploads.'; end if;
  select c.id into v_completion_id from public.completions c
    where c.user_id=v_user and c.activity_id=p_activity_id for share;
  if not found then raise exception 'Complete this experience before sharing its accomplishment.'; end if;
  select a.city_id,a.title into v_city_id,v_title from public.activities a
    where a.id=p_activity_id and a.publication_status='published';
  if not found then raise exception 'This catalogue experience is no longer available to share.'; end if;
  insert into public.community_posts(author_id,post_type,title,body,image_path,activity_id,city_id,visibility)
    values(v_user,'completed_experience',v_title,p_body,p_image_path,p_activity_id,v_city_id,p_visibility)
    returning id into v_post_id;
  if p_context_type<>'default' then
    perform public.apply_earned_post_list_context(v_post_id,v_completion_id,p_context_type,p_collection_id);
  end if;
  return v_post_id;
end;
$publish$;
revoke all on function public.publish_earned_completion_post(uuid,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.publish_earned_completion_post(uuid,text,text,text,text,uuid) to authenticated;

-- The 038 identity guards still protect city snapshots. Extend protection to
-- collection-only completions/posts without changing either existing guard.
create function public.guard_completion_collection_list_context_identity()
returns trigger language plpgsql security definer set search_path='' as $guard$
begin
  if (new.id,new.user_id,new.activity_id) is distinct from (old.id,old.user_id,old.activity_id)
    and exists(select 1 from public.completion_collection_list_contexts s where s.completion_id=old.id)
  then raise exception 'A numbered completion cannot be reassigned to a different experience or explorer.'; end if;
  return new;
end;
$guard$;
revoke all on function public.guard_completion_collection_list_context_identity() from public,anon,authenticated;
create trigger guard_completion_collection_list_context_identity
  before update of id,user_id,activity_id on public.completions
  for each row execute function public.guard_completion_collection_list_context_identity();

create function public.guard_community_post_collection_list_context_identity()
returns trigger language plpgsql security definer set search_path='' as $guard$
begin
  if (new.id,new.author_id,new.post_type,new.activity_id,new.city_id,new.personal_experience_id)
    is distinct from (old.id,old.author_id,old.post_type,old.activity_id,old.city_id,old.personal_experience_id)
    and exists(select 1 from public.community_post_collection_list_contexts s where s.post_id=old.id)
  then raise exception 'A numbered completion post cannot be reassigned to a different experience or explorer.'; end if;
  return new;
end;
$guard$;
revoke all on function public.guard_community_post_collection_list_context_identity() from public,anon,authenticated;
create trigger guard_community_post_collection_list_context_identity
  before update of id,author_id,post_type,activity_id,city_id,personal_experience_id on public.community_posts
  for each row execute function public.guard_community_post_collection_list_context_identity();

do $guard$
declare t regclass; f regprocedure;
begin
  foreach t in array array['public.completion_collection_list_contexts'::regclass,'public.community_post_collection_list_contexts'::regclass] loop
    if not exists(select 1 from pg_class where oid=t and relrowsecurity)
      or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE')
      or has_any_column_privilege('authenticated',t,'INSERT,UPDATE')
      or has_table_privilege('authenticated',t,'DELETE,TRUNCATE')
      or has_table_privilege('anon',t,'DELETE,TRUNCATE')
      or not has_table_privilege('authenticated',t,'SELECT')
    then raise exception 'Unexpected earned collection snapshot privileges.'; end if;
  end loop;
  foreach f in array array['public.capture_completion_collection_list_contexts()'::regprocedure,
    'public.capture_community_post_collection_list_context()'::regprocedure,
    'public.apply_earned_post_list_context(uuid,uuid,text,uuid)'::regprocedure,
    'public.guard_completion_collection_list_context_identity()'::regprocedure,
    'public.guard_community_post_collection_list_context_identity()'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE')
      or not exists(select 1 from pg_proc where oid=f and prosecdef)
    then raise exception 'Unexpected internal collection context privileges.'; end if;
  end loop;
  foreach f in array array['public.complete_experience_with_list_context(uuid,uuid)'::regprocedure,
    'public.publish_earned_completion_post(uuid,text,text,text,text,uuid)'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE')
      or not exists(select 1 from pg_proc where oid=f and prosecdef)
    then raise exception 'Unexpected earned completion API privileges.'; end if;
  end loop;
  if exists(select 1 from public.completion_collection_list_contexts) or exists(select 1 from public.community_post_collection_list_contexts)
    then raise exception 'Unexpected collection snapshot backfill.'; end if;
  -- Confirm that the earlier city trigger will run first on new posts.
  if not exists(select 1 from pg_trigger where tgrelid='public.community_posts'::regclass
    and tgname='capture_community_post_city_list_context' and tgenabled='O')
  then raise exception 'Expected earned city context foundation is unavailable.'; end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
