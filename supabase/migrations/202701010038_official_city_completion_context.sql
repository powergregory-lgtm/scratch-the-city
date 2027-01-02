-- Capture an official list number and its text at the moment a member records
-- a new completion. Posts copy the earned snapshot, not the current order.
-- No backfill: historical items have no provable number at completion time.
begin;

create table public.completion_city_list_contexts(
  completion_id uuid primary key references public.completions(id) on delete cascade,
  activity_id uuid not null,
  city_id uuid not null,
  city_name text not null,
  country text not null,
  activity_title text not null,
  list_number integer not null check(list_number>0),
  captured_at timestamptz not null default clock_timestamp()
);
create table public.community_post_city_list_contexts(
  post_id uuid primary key references public.community_posts(id) on delete cascade,
  activity_id uuid not null,
  city_id uuid not null,
  city_name text not null,
  country text not null,
  activity_title text not null,
  list_number integer not null check(list_number>0),
  captured_at timestamptz not null
);
-- Only the parent record determines visibility; never grant a separate path
-- to a private memory or post, including to editorial administrators.
alter table public.completion_city_list_contexts enable row level security;
alter table public.community_post_city_list_contexts enable row level security;
revoke all on public.completion_city_list_contexts,public.community_post_city_list_contexts from public,anon,authenticated;
grant select on public.completion_city_list_contexts,public.community_post_city_list_contexts to authenticated;
create policy "Visible memories expose their earned city list context"
  on public.completion_city_list_contexts for select to authenticated
  using(exists(select 1 from public.completions c where c.id=completion_city_list_contexts.completion_id));
create policy "Visible posts expose their earned city list context"
  on public.community_post_city_list_contexts for select to authenticated
  using(exists(select 1 from public.community_posts p where p.id=community_post_city_list_contexts.post_id));

create function public.capture_completion_city_list_context()
returns trigger language plpgsql security definer set search_path='' as $capture$
declare v_city_id uuid; v_city_name text; v_country text; v_title text; v_number integer;
begin
  -- Only capture the signed-in member's newly recorded accomplishment. Seed
  -- or maintenance inserts lacking a member identity receive no attribution.
  if auth.uid() is distinct from new.user_id then return new; end if;
  select a.city_id,c.name,c.country,a.title into v_city_id,v_city_name,v_country,v_title
    from public.activities a join public.cities c on c.id=a.city_id
    where a.id=new.activity_id and a.publication_status='published' and a.is_official_city_list;
  if not found then return new; end if;
  v_number:=array_position(public.read_official_city_list_order(v_city_id),new.activity_id);
  if v_number is null then return new; end if;
  insert into public.completion_city_list_contexts(completion_id,activity_id,city_id,city_name,country,activity_title,list_number)
    values(new.id,new.activity_id,v_city_id,v_city_name,v_country,v_title,v_number);
  return new;
end;
$capture$;
revoke all on function public.capture_completion_city_list_context() from public,anon,authenticated;
create trigger capture_completion_city_list_context
  after insert on public.completions for each row execute function public.capture_completion_city_list_context();

create function public.capture_community_post_city_list_context()
returns trigger language plpgsql security definer set search_path='' as $capture$
begin
  if auth.uid() is distinct from new.author_id or new.post_type is distinct from 'completed_experience'
    or new.activity_id is null or new.personal_experience_id is not null
  then return new; end if;
  -- A post about an experience is not proof of completion. Only the author's
  -- actual earned snapshot qualifies. Copy it independently so a later undo
  -- or catalogue correction cannot change the post's historical context.
  insert into public.community_post_city_list_contexts(post_id,activity_id,city_id,city_name,country,activity_title,list_number,captured_at)
    select new.id,s.activity_id,s.city_id,s.city_name,s.country,s.activity_title,s.list_number,s.captured_at
    from public.completions c join public.completion_city_list_contexts s on s.completion_id=c.id
    where c.user_id=new.author_id and c.activity_id=new.activity_id and s.activity_id=new.activity_id
      and (new.city_id is null or new.city_id=s.city_id);
  return new;
end;
$capture$;
revoke all on function public.capture_community_post_city_list_context() from public,anon,authenticated;
create trigger capture_community_post_city_list_context
  after insert on public.community_posts for each row execute function public.capture_community_post_city_list_context();

-- Prevent broad legacy UPDATE grants from reassigning a protected snapshot
-- to a different parent identity. Text, photo, rating and privacy updates
-- still work normally. Parent deletes retain normal semantics; post context
-- is independent of completion context.
create function public.guard_completion_city_list_context_identity()
returns trigger language plpgsql security definer set search_path='' as $guard$
begin
  if (new.id,new.user_id,new.activity_id) is distinct from (old.id,old.user_id,old.activity_id)
    and exists(select 1 from public.completion_city_list_contexts s where s.completion_id=old.id)
  then raise exception 'A numbered completion cannot be reassigned to a different experience or explorer.'; end if;
  return new;
end;
$guard$;
revoke all on function public.guard_completion_city_list_context_identity() from public,anon,authenticated;
create trigger guard_completion_city_list_context_identity
  before update of id,user_id,activity_id on public.completions
  for each row execute function public.guard_completion_city_list_context_identity();

create function public.guard_community_post_city_list_context_identity()
returns trigger language plpgsql security definer set search_path='' as $guard$
begin
  if (new.id,new.author_id,new.post_type,new.activity_id,new.city_id,new.personal_experience_id)
    is distinct from (old.id,old.author_id,old.post_type,old.activity_id,old.city_id,old.personal_experience_id)
    and exists(select 1 from public.community_post_city_list_contexts s where s.post_id=old.id)
  then raise exception 'A numbered completion post cannot be reassigned to a different experience or explorer.'; end if;
  return new;
end;
$guard$;
revoke all on function public.guard_community_post_city_list_context_identity() from public,anon,authenticated;
create trigger guard_community_post_city_list_context_identity
  before update of id,author_id,post_type,activity_id,city_id,personal_experience_id on public.community_posts
  for each row execute function public.guard_community_post_city_list_context_identity();

do $guard$
declare t regclass; f regprocedure;
begin
  foreach t in array array['public.completion_city_list_contexts'::regclass,'public.community_post_city_list_contexts'::regclass] loop
    if not exists(select 1 from pg_class where oid=t and relrowsecurity)
      or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE')
      or has_any_column_privilege('authenticated',t,'INSERT,UPDATE')
      or has_table_privilege('authenticated',t,'DELETE,TRUNCATE')
      or has_table_privilege('anon',t,'DELETE,TRUNCATE')
      or not has_table_privilege('authenticated',t,'SELECT')
    then raise exception 'Unexpected earned city list snapshot privileges.'; end if;
  end loop;
  foreach f in array array['public.capture_completion_city_list_context()'::regprocedure,
    'public.capture_community_post_city_list_context()'::regprocedure,
    'public.guard_completion_city_list_context_identity()'::regprocedure,
    'public.guard_community_post_city_list_context_identity()'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE')
      or not exists(select 1 from pg_proc where oid=f and prosecdef)
    then raise exception 'Unexpected earned city list snapshot trigger privileges.'; end if;
  end loop;
  if exists(select 1 from public.completion_city_list_contexts) or exists(select 1 from public.community_post_city_list_contexts)
  then raise exception 'Unexpected snapshot backfill.'; end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
