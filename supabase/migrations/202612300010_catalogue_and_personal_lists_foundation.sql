-- Scratch the City: catalogue governance, collections, saved destinations,
-- city visits, and private personal experiences.
--
-- Existing cities and activities remain available. Existing activities are
-- published but unverified until an STC administrator reviews them.
-- This migration only creates the database foundation; it does not change
-- the application UI or seed an administrator account.

begin;

-- ---------------------------------------------------------------------------
-- 1. Catalogue publication and verification
-- ---------------------------------------------------------------------------

alter table public.activities
  add column publication_status text not null default 'published'
    check (publication_status in ('draft', 'published', 'archived')),
  add column verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'rejected')),
  add column verified_at timestamptz,
  add column verified_by uuid references auth.users(id) on delete set null;

-- Preserve all existing catalogue entries as published, without claiming
-- verification. New records must start as drafts unless an editor explicitly
-- publishes them; publication (availability) is distinct from verification.
alter table public.activities alter column publication_status set default 'draft';

create index activities_publication_status_idx
  on public.activities (publication_status);
create index activities_verification_status_idx
  on public.activities (verification_status);

drop policy if exists "Activities are publicly readable" on public.activities;
-- The replacement policy is created after is_catalogue_admin() is defined below.

-- ---------------------------------------------------------------------------
-- 2. Secure catalogue roles
-- ---------------------------------------------------------------------------

create table public.catalogue_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table public.catalogue_contributors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  approved_at timestamptz not null default now(),
  approved_by uuid not null references auth.users(id) on delete restrict
);

alter table public.catalogue_admins enable row level security;
alter table public.catalogue_contributors enable row level security;

create or replace function public.is_catalogue_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.catalogue_admins ca
    where ca.user_id = (select auth.uid())
  );
$function$;

create or replace function public.is_catalogue_contributor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.catalogue_contributors cc
    where cc.user_id = (select auth.uid())
  );
$function$;

revoke all on function public.is_catalogue_admin() from public, anon, authenticated;
revoke all on function public.is_catalogue_contributor() from public, anon, authenticated;
-- The admin-check helper is also used by read policies evaluated for anonymous
-- visitors. It safely returns false when auth.uid() is null.
grant execute on function public.is_catalogue_admin() to anon, authenticated;
grant execute on function public.is_catalogue_contributor() to authenticated;

create policy "Published activities are publicly readable"
  on public.activities for select
  using (publication_status = 'published' or public.is_catalogue_admin());

-- Role records are not self-service. Initial administrators are bootstrapped
-- manually by the project owner in the Supabase SQL Editor after this migration.
revoke all on public.catalogue_admins from public, anon, authenticated;
grant select on public.catalogue_admins to authenticated;
create policy "Catalogue administrators can view administrator records"
  on public.catalogue_admins for select
  using (public.is_catalogue_admin());

revoke all on public.catalogue_contributors from public, anon, authenticated;
grant select, insert, update, delete on public.catalogue_contributors to authenticated;
create policy "Catalogue administrators can view contributors"
  on public.catalogue_contributors for select
  using (public.is_catalogue_admin());
create policy "Catalogue administrators can approve contributors"
  on public.catalogue_contributors for insert
  with check (public.is_catalogue_admin());
create policy "Catalogue administrators can update contributors"
  on public.catalogue_contributors for update
  using (public.is_catalogue_admin())
  with check (public.is_catalogue_admin());
create policy "Catalogue administrators can remove contributors"
  on public.catalogue_contributors for delete
  using (public.is_catalogue_admin());

-- The catalogue is archive-first. Remove destructive client privileges even if
-- these older tables inherited broad grants from database defaults.
revoke delete, truncate on public.cities, public.activities from public, anon, authenticated;
grant insert, update on public.activities to authenticated;
create policy "Catalogue administrators can create activities"
  on public.activities for insert
  with check (public.is_catalogue_admin());
create policy "Catalogue administrators can update activities"
  on public.activities for update
  using (public.is_catalogue_admin())
  with check (public.is_catalogue_admin());
-- No normal client role (including a catalogue administrator) may hard-delete
-- a city or activity. A future explicitly reviewed removal workflow must check
-- every dependent record; it is deliberately not included in this migration.
create policy "Clients cannot hard delete catalogue activities"
  on public.activities as restrictive for delete to anon, authenticated
  using (false);
create policy "Clients cannot hard delete catalogue cities"
  on public.cities as restrictive for delete to anon, authenticated
  using (false);

-- ---------------------------------------------------------------------------
-- 3. Member submissions and review queue
-- ---------------------------------------------------------------------------

create table public.catalogue_submissions (
  id uuid primary key default gen_random_uuid(),
  submitter_id uuid not null references auth.users(id) on delete cascade,
  submission_type text not null default 'suggestion'
    check (submission_type in ('suggestion', 'full_submission')),
  city_id uuid not null references public.cities(id) on delete restrict,
  proposed_title text not null check (length(trim(proposed_title)) > 0),
  proposed_description text,
  proposed_category text,
  proposed_image_url text,
  proposed_address text,
  proposed_website_url text,
  proposed_estimated_minutes integer
    check (proposed_estimated_minutes is null or proposed_estimated_minutes > 0),
  status text not null default 'pending'
    check (status in ('pending', 'under_review', 'approved', 'declined', 'withdrawn')),
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_notes text,
  resulting_activity_id uuid references public.activities(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index catalogue_submissions_submitter_idx
  on public.catalogue_submissions (submitter_id, created_at desc);
create index catalogue_submissions_review_queue_idx
  on public.catalogue_submissions (status, created_at);

alter table public.catalogue_submissions enable row level security;
revoke all on public.catalogue_submissions from public, anon, authenticated;
grant select, insert, update on public.catalogue_submissions to authenticated;

-- Member-created rows must enter the review queue as pending. Review metadata
-- and outcome fields are reserved for catalogue administrators.
create or replace function public.guard_catalogue_submission_fields()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if not public.is_catalogue_admin() then
    if tg_op = 'INSERT' then
      if new.status <> 'pending'
        or new.reviewer_id is not null
        or new.reviewed_at is not null
        or new.review_notes is not null
        or new.resulting_activity_id is not null then
        raise exception 'New catalogue submissions must enter the review queue as pending.';
      end if;
    else
      if new.submitter_id is distinct from old.submitter_id
        or new.submission_type is distinct from old.submission_type
        or new.status is distinct from old.status
        or new.reviewer_id is distinct from old.reviewer_id
        or new.reviewed_at is distinct from old.reviewed_at
        or new.review_notes is distinct from old.review_notes
        or new.resulting_activity_id is distinct from old.resulting_activity_id then
        raise exception 'Only catalogue administrators can change review details.';
      end if;
      if old.status <> 'pending' or new.status <> 'pending' then
        raise exception 'Only pending submissions can be edited by their submitter.';
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create trigger catalogue_submissions_guard_fields
  before insert or update on public.catalogue_submissions
  for each row execute function public.guard_catalogue_submission_fields();

create policy "Members can view their own catalogue submissions"
  on public.catalogue_submissions for select
  using (auth.uid() = submitter_id or public.is_catalogue_admin());

create policy "Members can submit suggestions and contributors can submit full entries"
  on public.catalogue_submissions for insert
  with check (
    auth.uid() = submitter_id
    and (
      submission_type = 'suggestion'
      or public.is_catalogue_contributor()
      or public.is_catalogue_admin()
    )
  );

create policy "Catalogue administrators can review submissions"
  on public.catalogue_submissions for update
  using (public.is_catalogue_admin())
  with check (public.is_catalogue_admin());

create policy "Members can edit their pending catalogue submissions"
  on public.catalogue_submissions for update
  using (auth.uid() = submitter_id and status = 'pending')
  with check (auth.uid() = submitter_id and status = 'pending');

-- ---------------------------------------------------------------------------
-- 4. Curated collections
-- ---------------------------------------------------------------------------

create table public.catalogue_collections (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  category text,
  image_url text,
  publication_status text not null default 'draft'
    check (publication_status in ('draft', 'published', 'archived')),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'rejected')),
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index catalogue_collections_publication_idx
  on public.catalogue_collections (publication_status);

create table public.catalogue_collection_activities (
  collection_id uuid not null references public.catalogue_collections(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete restrict,
  position integer not null default 0,
  added_at timestamptz not null default now(),
  primary key (collection_id, activity_id)
);

create index catalogue_collection_activities_activity_idx
  on public.catalogue_collection_activities (activity_id);

alter table public.catalogue_collections enable row level security;
alter table public.catalogue_collection_activities enable row level security;

revoke all on public.catalogue_collections, public.catalogue_collection_activities from public, anon, authenticated;
grant select on public.catalogue_collections, public.catalogue_collection_activities to anon, authenticated;
grant insert, update on public.catalogue_collections to authenticated;
grant insert, update, delete on public.catalogue_collection_activities to authenticated;

create policy "Published collections are publicly readable"
  on public.catalogue_collections for select
  using (publication_status = 'published' or public.is_catalogue_admin());
create policy "Catalogue administrators can create collections"
  on public.catalogue_collections for insert
  with check (public.is_catalogue_admin());
create policy "Catalogue administrators can update collections"
  on public.catalogue_collections for update
  using (public.is_catalogue_admin())
  with check (public.is_catalogue_admin());
create policy "Clients cannot hard delete catalogue collections"
  on public.catalogue_collections as restrictive for delete to anon, authenticated
  using (false);

-- Protect against destructive SQL and legacy cascading foreign keys as well.
-- Ordinary catalogue maintenance uses publication_status = 'archived' (cities
-- remain intact; city archival is a separate future design). These guards
-- deliberately block even privileged DELETE/TRUNCATE until an explicit
-- dependency-aware maintenance workflow has been designed and reviewed.
create or replace function public.prevent_catalogue_hard_removal()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  raise exception using
    errcode = '55000',
    message = 'Permanent catalogue removal is disabled. Use archival where available.';
  return null;
end;
$function$;

revoke all on function public.prevent_catalogue_hard_removal()
  from public, anon, authenticated;

create trigger prevent_city_hard_delete
  before delete on public.cities
  for each row execute function public.prevent_catalogue_hard_removal();
create trigger prevent_city_truncate
  before truncate on public.cities
  for each statement execute function public.prevent_catalogue_hard_removal();
create trigger prevent_activity_hard_delete
  before delete on public.activities
  for each row execute function public.prevent_catalogue_hard_removal();
create trigger prevent_activity_truncate
  before truncate on public.activities
  for each statement execute function public.prevent_catalogue_hard_removal();
create trigger prevent_collection_hard_delete
  before delete on public.catalogue_collections
  for each row execute function public.prevent_catalogue_hard_removal();
create trigger prevent_collection_truncate
  before truncate on public.catalogue_collections
  for each statement execute function public.prevent_catalogue_hard_removal();

create policy "Activities in published collections are publicly readable"
  on public.catalogue_collection_activities for select
  using (
    public.is_catalogue_admin()
    or exists (
      select 1
      from public.catalogue_collections c
      join public.activities a on a.id = catalogue_collection_activities.activity_id
      where c.id = catalogue_collection_activities.collection_id
        and c.publication_status = 'published'
        and a.publication_status = 'published'
    )
  );
create policy "Catalogue administrators can add collection experiences"
  on public.catalogue_collection_activities for insert
  with check (public.is_catalogue_admin());
create policy "Catalogue administrators can reorder collection experiences"
  on public.catalogue_collection_activities for update
  using (public.is_catalogue_admin())
  with check (public.is_catalogue_admin());
create policy "Catalogue administrators can remove collection experiences"
  on public.catalogue_collection_activities for delete
  using (public.is_catalogue_admin());

-- ---------------------------------------------------------------------------
-- 5. Members can save cities and separately record city visits
-- ---------------------------------------------------------------------------

create table public.user_saved_cities (
  user_id uuid not null references auth.users(id) on delete cascade,
  city_id uuid not null references public.cities(id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (user_id, city_id)
);

create index user_saved_cities_city_idx on public.user_saved_cities (city_id);

create table public.user_city_visits (
  user_id uuid not null references auth.users(id) on delete cascade,
  city_id uuid not null references public.cities(id) on delete cascade,
  visited_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, city_id)
);

create index user_city_visits_city_idx on public.user_city_visits (city_id);

alter table public.user_saved_cities enable row level security;
alter table public.user_city_visits enable row level security;

revoke all on public.user_saved_cities, public.user_city_visits from public, anon, authenticated;
grant select, insert, delete on public.user_saved_cities to authenticated;
grant select, insert, update, delete on public.user_city_visits to authenticated;

create policy "Members can view their saved cities"
  on public.user_saved_cities for select using (auth.uid() = user_id);
create policy "Members can save cities"
  on public.user_saved_cities for insert with check (auth.uid() = user_id);
create policy "Members can unsave their cities"
  on public.user_saved_cities for delete using (auth.uid() = user_id);

create policy "Members can view their city visits"
  on public.user_city_visits for select using (auth.uid() = user_id);
create policy "Members can record city visits"
  on public.user_city_visits for insert with check (auth.uid() = user_id);
create policy "Members can update their city visits"
  on public.user_city_visits for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "Members can remove their city visits"
  on public.user_city_visits for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 6. Members can save collections independently of their individual items
-- ---------------------------------------------------------------------------

create table public.user_saved_collections (
  user_id uuid not null references auth.users(id) on delete cascade,
  collection_id uuid not null references public.catalogue_collections(id) on delete cascade,
  saved_at timestamptz not null default now(),
  completed_at timestamptz,
  completed_item_count integer,
  primary key (user_id, collection_id),
  constraint saved_collection_completion_snapshot_valid check (
    (completed_at is null and completed_item_count is null)
    or (completed_at is not null and completed_item_count is not null
        and completed_item_count > 0)
  )
);

create index user_saved_collections_collection_idx
  on public.user_saved_collections (collection_id);

alter table public.user_saved_collections enable row level security;
-- Completion fields must never be supplied by the client, including via upsert.
-- Remove default table-level grants before granting only the save columns.
revoke all on public.user_saved_collections from public, anon, authenticated;
grant select, delete on public.user_saved_collections to authenticated;
grant insert (user_id, collection_id) on public.user_saved_collections to authenticated;

create policy "Members can view their saved collections"
  on public.user_saved_collections for select using (auth.uid() = user_id);
create policy "Members can save published collections"
  on public.user_saved_collections for insert to authenticated
  with check (
    auth.uid() = user_id
    and completed_at is null
    and completed_item_count is null
    and exists (
      select 1 from public.catalogue_collections c
      where c.id = collection_id
        and c.publication_status = 'published'
    )
  );
create policy "Members can remove their saved collections"
  on public.user_saved_collections for delete using (auth.uid() = user_id);

-- Preserve the title and the earned snapshot in a member's existing save;
-- archived collections are not available to newly save or discover.
-- Use a narrow member-specific security-definer predicate: the saved-collection
-- INSERT policy already reads catalogue_collections, so a reciprocal direct
-- RLS subquery could cause recursive policy evaluation.
create or replace function public.member_has_saved_catalogue_collection(p_collection_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.user_saved_collections usc
    where usc.collection_id = p_collection_id
      and usc.user_id = (select auth.uid())
  );
$function$;

revoke all on function public.member_has_saved_catalogue_collection(uuid)
  from public, anon, authenticated;
grant execute on function public.member_has_saved_catalogue_collection(uuid)
  to authenticated;

-- Discovery clients must filter explicitly to publication_status = 'published'
-- before the application enables catalogue archival.
create policy "Members can read archived collections already saved"
  on public.catalogue_collections for select to authenticated
  using (
    publication_status = 'archived'
    and public.member_has_saved_catalogue_collection(id)
  );

-- Collection completion is an explicit confirmation. It is permitted only
-- when every currently included, published experience is in the member's
-- completions. The item count is retained as an achievement snapshot if the
-- collection is edited later.
create or replace function public.confirm_collection_completion(p_collection_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_total integer;
  v_completed integer;
  v_snapshot_at timestamptz;
  v_snapshot_count integer;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to complete a collection.';
  end if;

  -- Serialize confirmation with another confirmation or removal of this save.
  select usc.completed_at, usc.completed_item_count
    into v_snapshot_at, v_snapshot_count
  from public.user_saved_collections usc
  where usc.user_id = v_user_id
    and usc.collection_id = p_collection_id
  for update;

  if not found then
    raise exception 'Save this collection to My List before completing it.';
  end if;

  -- A previously earned achievement survives editorial changes, including
  -- later archival; do not require the member to earn the same snapshot again.
  if v_snapshot_at is not null then
    return jsonb_build_object(
      'success', true,
      'completed_at', v_snapshot_at,
      'completed_item_count', v_snapshot_count
    );
  end if;

  -- Hold the collection row stable while confirming its current publication.
  perform 1
  from public.catalogue_collections c
  where c.id = p_collection_id
    and c.publication_status = 'published'
  for share;

  if not found then
    raise exception 'This collection is not currently available.';
  end if;

  -- Measure both counts in a single statement, using the same database
  -- snapshot. Only published activities are counted in this draft rule;
  -- confirm the archival/seasonal eligibility rule before launch.
  select count(*)::integer,
         (count(*) filter (where co.activity_id is not null))::integer
    into v_total, v_completed
  from public.catalogue_collection_activities cca
  join public.activities a on a.id = cca.activity_id
  left join public.completions co
    on co.activity_id = a.id
   and co.user_id = v_user_id
  where cca.collection_id = p_collection_id
    and a.publication_status = 'published';

  if v_total = 0 then
    raise exception 'This collection does not have any published experiences yet.';
  end if;
  if v_completed <> v_total then
    raise exception 'Complete every experience in this collection before confirming it.';
  end if;

  update public.user_saved_collections
  set completed_at = now(),
      completed_item_count = v_total
  where user_id = v_user_id
    and collection_id = p_collection_id
  returning completed_at, completed_item_count
    into v_snapshot_at, v_snapshot_count;

  return jsonb_build_object(
    'success', true,
    'completed_at', v_snapshot_at,
    'completed_item_count', v_snapshot_count
  );
end;
$function$;

revoke all on function public.confirm_collection_completion(uuid) from public, anon, authenticated;
grant execute on function public.confirm_collection_completion(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Private personal experiences / side quests
-- ---------------------------------------------------------------------------

create table public.personal_experiences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  category text,
  status text not null default 'planned'
    check (status in ('planned', 'completed')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint personal_experience_completion_consistent check (
    (status = 'planned' and completed_at is null)
    or (status = 'completed' and completed_at is not null)
  )
);

create index personal_experiences_user_idx
  on public.personal_experiences (user_id, created_at desc);

alter table public.personal_experiences enable row level security;
revoke all on public.personal_experiences from public, anon, authenticated;
grant select, insert, update, delete on public.personal_experiences to authenticated;

create policy "Members can view their private personal experiences"
  on public.personal_experiences for select using (auth.uid() = user_id);
create policy "Members can create their personal experiences"
  on public.personal_experiences for insert with check (auth.uid() = user_id);
create policy "Members can update their personal experiences"
  on public.personal_experiences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "Members can delete their personal experiences"
  on public.personal_experiences for delete using (auth.uid() = user_id);


-- Optional Community sharing for a member's own personal side quest.
-- Sharing creates a post reference; it does not publish the side quest as a
-- catalogue activity. Deleting the post leaves the personal experience intact.
alter table public.community_posts
  add column personal_experience_id uuid
    references public.personal_experiences(id) on delete set null;

create index community_posts_personal_experience_idx
  on public.community_posts (personal_experience_id)
  where personal_experience_id is not null;

create or replace function public.validate_community_personal_experience_owner()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.personal_experience_id is not null then
    if new.activity_id is not null then
      raise exception 'A personal side quest cannot also be linked as a public catalogue experience.';
    end if;
    if not exists (
      select 1
      from public.personal_experiences pe
      where pe.id = new.personal_experience_id
        and pe.user_id = new.author_id
    ) then
      raise exception 'You can only share your own personal experience.';
    end if;
  end if;
  return new;
end;
$function$;

create trigger community_posts_personal_experience_owner_check
  before insert or update of personal_experience_id, author_id, activity_id
  on public.community_posts
  for each row
  execute function public.validate_community_personal_experience_owner();

-- ---------------------------------------------------------------------------
-- 8. Compatibility with existing list, completion, travel and Community data
-- ---------------------------------------------------------------------------

-- The live preflight confirmed the SELECT policies of these existing tables
-- limit access to a user's own saves, visible memories, member travel plans,
-- and permitted Community posts. Reuse those existing restrictions; do not
-- expose arbitrary draft activities or archived activities in public discovery.
-- The application must filter its discovery queries to published activities
-- before enabling archival (the existing app currently loads a shared list).
create policy "Members can read archived activities in existing histories"
  on public.activities for select to authenticated
  using (
    publication_status = 'archived'
    and (
      exists (
        select 1 from public.list_activities la
        join public.user_lists ul on ul.id = la.list_id
        where la.activity_id = activities.id and ul.user_id = auth.uid()
      )
      or exists (
        select 1 from public.completions co
        where co.activity_id = activities.id
      )
      or exists (
        select 1 from public.travel_plan_activities tpa
        where tpa.activity_id = activities.id
          and public.is_travel_plan_member(tpa.plan_id)
      )
      or exists (
        select 1 from public.community_posts cp
        where cp.activity_id = activities.id and cp.author_id = auth.uid()
      )
    )
  );

-- Historical references remain editable (journal text, travel ordering, post
-- text). New references, including through a security-definer RPC, must point
-- to an existing published activity. A published legacy/unverified activity
-- remains eligible; verification is a separate editorial designation.
-- A row lock serializes new reference creation with an archive/status change.
create or replace function public.require_published_activity_reference()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.activity_id is not distinct from old.activity_id then
      return new;
    end if;
  end if;
  if new.activity_id is null then
    return new;
  end if;
  perform 1
  from public.activities a
  where a.id = new.activity_id and a.publication_status = 'published'
  for share;
  if not found then
    raise exception using
      errcode = '23514',
      message = 'This catalogue experience is not currently available to add.';
  end if;
  return new;
end;
$function$;

create trigger list_activities_require_published_reference
  before insert or update of activity_id on public.list_activities
  for each row execute function public.require_published_activity_reference();
create trigger completions_require_published_reference
  before insert or update of activity_id on public.completions
  for each row execute function public.require_published_activity_reference();
create trigger travel_plan_activities_require_published_reference
  before insert or update of activity_id on public.travel_plan_activities
  for each row execute function public.require_published_activity_reference();
create trigger community_posts_require_published_reference
  before insert or update of activity_id on public.community_posts
  for each row execute function public.require_published_activity_reference();

revoke all on function public.require_published_activity_reference()
  from public, anon, authenticated;

-- Existing completion RPC is intended for signed-in members. The live
-- preflight confirmed its exact signature and unnecessary anonymous EXECUTE.
-- The insert trigger above also covers writes made inside its definer context.
revoke execute on function public.complete_experience(uuid) from public, anon;
grant execute on function public.complete_experience(uuid) to authenticated;

-- The main-project preflight found TRUNCATE granted to both client roles on
-- existing tables, even where row-level DELETE was denied. Explicitly remove
-- the whole-table privilege on every new foundation table; RLS cannot guard it.
revoke truncate on table
  public.catalogue_admins,
  public.catalogue_contributors,
  public.catalogue_submissions,
  public.catalogue_collections,
  public.catalogue_collection_activities,
  public.user_saved_cities,
  public.user_city_visits,
  public.user_saved_collections,
  public.personal_experiences
from public, anon, authenticated;

-- Fail transactionally if indirect grants still permit whole-table removal.
do $check$
begin
  if exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join pg_catalog.pg_roles r
    where n.nspname = 'public'
      and c.relname in (
        'cities', 'activities', 'catalogue_admins', 'catalogue_contributors',
        'catalogue_submissions', 'catalogue_collections',
        'catalogue_collection_activities', 'user_saved_cities', 'user_city_visits',
        'user_saved_collections', 'personal_experiences'
      )
      and r.rolname in ('anon', 'authenticated')
      and has_table_privilege(r.oid, c.oid, 'TRUNCATE')
  ) then
    raise exception 'A client role still inherits TRUNCATE access; review grants before continuing.';
  end if;
end;
$check$;

notify pgrst, 'reload schema';

commit;
