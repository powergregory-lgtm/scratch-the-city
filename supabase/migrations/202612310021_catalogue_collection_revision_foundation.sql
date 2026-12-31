-- STC: introduce immutable collection revision and achievement records.
-- Baseline older published/archived checklists without rewriting their rows.
-- Existing earned dates/counts are retained as legacy evidence, never guessed.
-- Published checklist editing is NOT enabled by this migration.
begin;

lock table public.catalogue_collections,public.catalogue_collection_activities,public.user_saved_collections in share row exclusive mode;

do $preflight$
begin
  if exists(select 1 from public.catalogue_collections c
      left join public.catalogue_collection_activities l on l.collection_id=c.id
      left join public.activities a on a.id=l.activity_id
      where c.publication_status='published' group by c.id
      having count(l.activity_id)=0
        or count(l.activity_id)<>(count(*) filter(where a.publication_status='published'))
        or count(distinct l.position)<>count(l.activity_id)
        or min(l.position)<>1 or max(l.position)<>count(l.activity_id)) then
    raise exception 'Resolve empty, unordered or unavailable published checklists before enabling revisions.';
  end if;
  if exists(select 1 from public.user_saved_collections s join public.catalogue_collections c on c.id=s.collection_id
      where s.completed_at is not null and c.publication_status='draft') then
    raise exception 'Resolve historical earned private drafts before enabling revisions.';
  end if;
end;
$preflight$;

create table public.catalogue_collection_revisions (
  collection_id uuid not null references public.catalogue_collections(id) on delete restrict,
  revision_number integer not null check(revision_number>0),
  activity_ids uuid[] not null check(coalesce(array_ndims(activity_ids),1)=1 and array_position(activity_ids,null::uuid) is null),
  recorded_at timestamptz not null default now(),
  recorded_by uuid references auth.users(id) on delete set null,
  source text not null check(source in ('baseline','initial_publication','editorial')),
  reason text not null check(length(reason) between 1 and 500 and reason ~ '[^[:space:]]'),
  primary key(collection_id,revision_number)
);
create table public.user_collection_revision_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  collection_id uuid not null,
  revision_number integer not null,
  completed_at timestamptz not null,
  completed_item_count integer not null check(completed_item_count>0),
  completed_activity_ids uuid[],
  evidence_status text not null check(evidence_status in ('recorded','legacy_count_only')),
  primary key(user_id,collection_id,revision_number),
  foreign key(collection_id,revision_number) references public.catalogue_collection_revisions(collection_id,revision_number) on delete restrict,
  constraint collection_achievement_evidence_valid check(
    (evidence_status='legacy_count_only' and completed_activity_ids is null and revision_number=1)
    or (evidence_status='recorded' and completed_activity_ids is not null
       and array_ndims(completed_activity_ids)=1
       and array_position(completed_activity_ids,null::uuid) is null
       and cardinality(completed_activity_ids)=completed_item_count)
  )
);
create index user_collection_revision_achievements_revision_idx
  on public.user_collection_revision_achievements(collection_id,revision_number);
alter table public.catalogue_collection_revisions enable row level security;
alter table public.user_collection_revision_achievements enable row level security;
revoke all on public.catalogue_collection_revisions,public.user_collection_revision_achievements from public,anon,authenticated;
grant select on public.catalogue_collection_revisions,public.user_collection_revision_achievements to authenticated;
create policy "Catalogue administrators can read collection revisions"
  on public.catalogue_collection_revisions for select to authenticated using(public.is_catalogue_admin());
create policy "Members can read their own collection revision achievements"
  on public.user_collection_revision_achievements for select to authenticated using(auth.uid()=user_id);

-- Baseline means the checklist as it exists at rollout, not its original
-- publication date or any historic member's exact checklist.
insert into public.catalogue_collection_revisions(collection_id,revision_number,activity_ids,source,reason)
select c.id,1,coalesce((select array_agg(l.activity_id order by l.position,l.activity_id)
  from public.catalogue_collection_activities l where l.collection_id=c.id),array[]::uuid[]),
  'baseline','Checklist at introduction of collection versioning'
from public.catalogue_collections c where c.publication_status in ('published','archived');

-- Associate pre-version achievements with the baseline for compatibility.
-- The old date/count is authoritative; the historic activity IDs are unknown.
insert into public.user_collection_revision_achievements(user_id,collection_id,revision_number,completed_at,completed_item_count,completed_activity_ids,evidence_status)
select s.user_id,s.collection_id,1,s.completed_at,s.completed_item_count,null,'legacy_count_only'
from public.user_saved_collections s where s.completed_at is not null;

-- First publication records v1, re-publication must match the latest exact
-- ordered snapshot. Existing editorial and availability RPCs remain unchanged.
create function public.record_initial_collection_revision()
returns trigger language plpgsql security definer set search_path=''
as $revision$
declare
  v_ids uuid[];
  v_count integer;
  v_available integer;
  v_positions integer;
  v_min integer;
  v_max integer;
  v_existing public.catalogue_collection_revisions%rowtype;
begin
  if new.publication_status<>'published' or old.publication_status=new.publication_status then return new; end if;
  perform a.id from public.activities a join public.catalogue_collection_activities l on l.activity_id=a.id
    where l.collection_id=new.id order by a.id for share of a;
  select coalesce(array_agg(l.activity_id order by l.position,l.activity_id),array[]::uuid[]),
    count(*)::integer,(count(*) filter(where a.publication_status='published'))::integer,
    count(distinct l.position)::integer,min(l.position),max(l.position)
  into v_ids,v_count,v_available,v_positions,v_min,v_max
  from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id where l.collection_id=new.id;
  if v_count=0 or v_available<>v_count or v_positions<>v_count or v_min<>1 or v_max<>v_count then
    raise exception 'Only a complete, ordered published checklist can establish a collection revision.';
  end if;
  select * into v_existing from public.catalogue_collection_revisions where collection_id=new.id order by revision_number desc limit 1;
  if found then
    if v_existing.activity_ids is distinct from v_ids then
      raise exception 'The collection checklist no longer matches its saved revision. Review it before restoring.';
    end if;
  else
    if old.publication_status<>'draft' then raise exception 'This collection is missing its baseline revision.'; end if;
    insert into public.catalogue_collection_revisions(collection_id,revision_number,activity_ids,recorded_by,source,reason)
    values(new.id,1,v_ids,auth.uid(),'initial_publication','First collection publication');
  end if;
  return new;
end;
$revision$;
revoke all on function public.record_initial_collection_revision() from public,anon,authenticated;
create trigger collection_record_initial_revision
  after update of publication_status on public.catalogue_collections
  for each row execute function public.record_initial_collection_revision();

-- Existing UI prevents removing earned collections. Enforce the same client
-- rule on the server, while allowing removal of unearned saved collections.
-- The separate achievement record is independent of the save and survives it.
create policy "Clients cannot remove earned collection saves"
  on public.user_saved_collections as restrictive for delete to anon,authenticated
  using(completed_at is null);

-- New explicit confirmation requires the reviewed revision number. Existing
-- achievements are idempotent; only the CURRENT published revision may be newly
-- earned. Serialize with archival/revision changes and member save removal.
create function public.confirm_collection_revision_completion(p_collection_id uuid,p_revision_number integer)
returns jsonb
language plpgsql security definer set search_path=''
as $confirm$
declare
  v_user_id uuid:=auth.uid();
  v_status text;
  v_revision public.catalogue_collection_revisions%rowtype;
  v_earned public.user_collection_revision_achievements%rowtype;
  v_ids uuid[];
  v_count integer;
  v_available integer;
  v_completed integer;
  v_positions integer;
  v_min integer;
  v_max integer;
begin
  if v_user_id is null then raise exception 'You must be signed in to complete a collection.'; end if;
  if p_revision_number is null or p_revision_number<1 then raise exception 'Review the current collection revision before confirming it.'; end if;
  select publication_status into v_status from public.catalogue_collections where id=p_collection_id for share;
  if not found then raise exception 'This collection is not currently available.'; end if;
  perform 1 from public.user_saved_collections where user_id=v_user_id and collection_id=p_collection_id for update;
  if not found then raise exception 'Save this collection to My List before completing it.'; end if;
  select * into v_earned from public.user_collection_revision_achievements
    where user_id=v_user_id and collection_id=p_collection_id and revision_number=p_revision_number;
  if not found then
    if v_status<>'published' then raise exception 'This collection is not currently available.'; end if;
    select * into v_revision from public.catalogue_collection_revisions
      where collection_id=p_collection_id order by revision_number desc limit 1;
    if not found or v_revision.revision_number<>p_revision_number then
      raise exception 'The collection checklist changed. Refresh and review the current revision.';
    end if;
    -- A new achievement uses the exact current ordered IDs, not just a total.
    -- Count completion presence rather than joining possibly duplicate rows.
    select coalesce(array_agg(l.activity_id order by l.position,l.activity_id),array[]::uuid[]),
      count(*)::integer,(count(*) filter(where a.publication_status='published'))::integer,
      (count(*) filter(where exists(select 1 from public.completions co where co.activity_id=l.activity_id and co.user_id=v_user_id)))::integer,
      count(distinct l.position)::integer,min(l.position),max(l.position)
    into v_ids,v_count,v_available,v_completed,v_positions,v_min,v_max
    from public.catalogue_collection_activities l join public.activities a on a.id=l.activity_id
    where l.collection_id=p_collection_id;
    if v_count=0 then raise exception 'This collection does not have any published experiences yet.'; end if;
    if v_ids is distinct from v_revision.activity_ids or v_available<>v_count or v_positions<>v_count or v_min<>1 or v_max<>v_count then
      raise exception 'The collection checklist does not match its current published revision. Refresh and review.';
    end if;
    if v_completed<>v_count then raise exception 'Complete every experience in this collection before confirming it.'; end if;
    insert into public.user_collection_revision_achievements(user_id,collection_id,revision_number,completed_at,completed_item_count,completed_activity_ids,evidence_status)
    values(v_user_id,p_collection_id,p_revision_number,now(),v_count,v_ids,'recorded')
    returning * into strict v_earned;
    -- The compatibility fields retain the FIRST earned date/count. Never
    -- overwrite them with a newer revision, and never award extra points here.
    update public.user_saved_collections set completed_at=v_earned.completed_at,completed_item_count=v_earned.completed_item_count
      where user_id=v_user_id and collection_id=p_collection_id and completed_at is null;
  end if;
  return jsonb_build_object('success',true,'completed_at',v_earned.completed_at,
    'completed_item_count',v_earned.completed_item_count,'revision_number',v_earned.revision_number,
    'evidence_status',v_earned.evidence_status);
end;
$confirm$;
revoke all on function public.confirm_collection_revision_completion(uuid,integer) from public,anon,authenticated;
grant execute on function public.confirm_collection_revision_completion(uuid,integer) to authenticated;

-- Compatibility: old clients keep seeing their first earned snapshot, even
-- on archival; before earning anything they may confirm v1 as before. Once
-- a later revision exists, a version-aware client must deliberately confirm
-- it, so an older client cannot accidentally earn a different checklist.
create or replace function public.confirm_collection_completion(p_collection_id uuid)
returns jsonb
language plpgsql security definer set search_path=''
as $legacy$
declare
  v_user_id uuid:=auth.uid();
  v_status text;
  v_saved_at timestamptz;
  v_saved_count integer;
  v_current integer;
begin
  if v_user_id is null then raise exception 'You must be signed in to complete a collection.'; end if;
  select publication_status into v_status from public.catalogue_collections where id=p_collection_id for share;
  if not found then raise exception 'This collection is not currently available.'; end if;
  select completed_at,completed_item_count into v_saved_at,v_saved_count
    from public.user_saved_collections where user_id=v_user_id and collection_id=p_collection_id for update;
  if not found then raise exception 'Save this collection to My List before completing it.'; end if;
  if v_saved_at is not null then
    return jsonb_build_object('success',true,'completed_at',v_saved_at,'completed_item_count',v_saved_count);
  end if;
  if v_status<>'published' then raise exception 'This collection is not currently available.'; end if;
  select max(revision_number) into v_current from public.catalogue_collection_revisions where collection_id=p_collection_id;
  if v_current is distinct from 1 then raise exception 'Refresh the app to review the current collection revision before confirming.'; end if;
  return public.confirm_collection_revision_completion(p_collection_id,1)-array['revision_number','evidence_status'];
end;
$legacy$;
revoke all on function public.confirm_collection_completion(uuid) from public,anon,authenticated;
grant execute on function public.confirm_collection_completion(uuid) to authenticated;

do $guard$
declare t text; r text;
begin
  foreach t in array array['public.catalogue_collection_revisions','public.user_collection_revision_achievements'] loop
    if not exists(select 1 from pg_class c where c.oid=to_regclass(t) and c.relrowsecurity and not c.relforcerowsecurity) then
      raise exception 'Expected revision RLS is missing: %',t;
    end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,t,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege(r,t,'INSERT,UPDATE') then
        raise exception 'Unexpected revision client write privileges: %, %',r,t;
      end if;
    end loop;
    if has_table_privilege('anon',t,'SELECT') or not has_table_privilege('authenticated',t,'SELECT') then
      raise exception 'Unexpected revision read privileges: %',t;
    end if;
  end loop;
  if (select count(*) from public.catalogue_collection_revisions)<>(select count(*) from public.catalogue_collections where publication_status in ('published','archived'))
    or (select count(*) from public.user_collection_revision_achievements)<>(select count(*) from public.user_saved_collections where completed_at is not null)
    or has_function_privilege('anon','public.confirm_collection_revision_completion(uuid,integer)','EXECUTE')
    or not has_function_privilege('authenticated','public.confirm_collection_revision_completion(uuid,integer)','EXECUTE')
    or has_function_privilege('anon','public.confirm_collection_completion(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.confirm_collection_completion(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.record_initial_collection_revision()','EXECUTE')
    or has_function_privilege('anon','public.record_initial_collection_revision()','EXECUTE')
    or to_regprocedure('public.manage_catalogue_collection(uuid,text,jsonb,jsonb,text)') is null
    or not exists(select 1 from pg_trigger where tgrelid='public.user_saved_collections'::regclass and tgname='catalogue_collection_save_availability' and tgenabled<>'D')
    then raise exception 'Revision backfill or protected workflow boundary is incomplete.'; end if;
end;
$guard$;
notify pgrst,'reload schema';
commit;
