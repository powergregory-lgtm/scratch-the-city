#!/usr/bin/env bash
# Disposable catalogue DB regression test. Never connects to Supabase.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FIXTURE="$ROOT/supabase/tests/catalogue_fixture.sql"
REWARDS="$ROOT/supabase/migrations/202612280006_rewards_and_achievements.sql"
UNDO="$ROOT/supabase/migrations/202612280008_undo_completion.sql"
RETURN="$ROOT/supabase/migrations/202612280008_return_memory_to_list.sql"
MIGRATION="$ROOT/supabase/migrations/202612300010_catalogue_and_personal_lists_foundation.sql"
TESTS="$ROOT/supabase/tests/catalogue_regression.sql"
DRAFT="$ROOT/supabase/maintenance/create_first_collection_draft.sql"
PUBLISH="$ROOT/supabase/maintenance/publish_first_collection.sql"
CITY_MIGRATION="$ROOT/supabase/migrations/202612300012_official_city_completion.sql"
CITY_TESTS="$ROOT/supabase/tests/official_city_completion_regression.sql"
ADMIN_BOOTSTRAP="$ROOT/supabase/maintenance/bootstrap_first_catalogue_admin.sql"
DRAFT_EDITOR_TESTS="$ROOT/supabase/tests/catalogue_draft_editor_regression.sql"
EDITORIAL_MIGRATION="$ROOT/supabase/migrations/202612300013_catalogue_editorial_workflow.sql"
EDITORIAL_TESTS="$ROOT/supabase/tests/catalogue_editorial_workflow_regression.sql"
SUBMISSION_MIGRATION="$ROOT/supabase/migrations/202612300014_catalogue_submission_workflow.sql"
SUBMISSION_TESTS="$ROOT/supabase/tests/catalogue_submission_workflow_regression.sql"
SUBMISSION_PREFLIGHT="$ROOT/supabase/checks/catalogue_submission_workflow_read_only.sql"
NOTIFICATION_FIXTURE="$ROOT/supabase/tests/catalogue_notification_fixture.sql"
NOTIFICATION_MIGRATION="$ROOT/supabase/migrations/202612300015_catalogue_submission_notifications.sql"
NOTIFICATION_TESTS="$ROOT/supabase/tests/catalogue_submission_notification_regression.sql"
PUBLISHED_EDIT_MIGRATION="$ROOT/supabase/migrations/202612300016_catalogue_published_corrections.sql"
PUBLISHED_EDIT_TESTS="$ROOT/supabase/tests/catalogue_published_correction_regression.sql"
PUBLISHED_EDIT_CHECK="$ROOT/supabase/checks/catalogue_published_corrections_read_only.sql"
LIFECYCLE_MIGRATION="$ROOT/supabase/migrations/202612300017_catalogue_activity_lifecycle.sql"
LIFECYCLE_TESTS="$ROOT/supabase/tests/catalogue_activity_lifecycle_regression.sql"
LIFECYCLE_CHECK="$ROOT/supabase/checks/catalogue_activity_lifecycle_read_only.sql"
COLLECTION_DRAFT_MIGRATION="$ROOT/supabase/migrations/202612310018_catalogue_collection_drafts.sql"
COLLECTION_DRAFT_TESTS="$ROOT/supabase/tests/catalogue_collection_draft_regression.sql"
COLLECTION_DRAFT_CHECK="$ROOT/supabase/checks/catalogue_collection_drafts_read_only.sql"
COLLECTION_EDITORIAL_MIGRATION="$ROOT/supabase/migrations/202612310019_catalogue_collection_editorial_workflow.sql"
COLLECTION_EDITORIAL_TESTS="$ROOT/supabase/tests/catalogue_collection_editorial_regression.sql"
COLLECTION_EDITORIAL_CHECK="$ROOT/supabase/checks/catalogue_collection_editorial_read_only.sql"
COLLECTION_MANAGEMENT_MIGRATION="$ROOT/supabase/migrations/202612310020_catalogue_collection_management.sql"
COLLECTION_MANAGEMENT_TESTS="$ROOT/supabase/tests/catalogue_collection_management_regression.sql"
COLLECTION_MANAGEMENT_CHECK="$ROOT/supabase/checks/catalogue_collection_management_read_only.sql"
COLLECTION_REVISION_MIGRATION="$ROOT/supabase/migrations/202612310021_catalogue_collection_revision_foundation.sql"
COLLECTION_REVISION_TESTS="$ROOT/supabase/tests/catalogue_collection_revision_regression.sql"
COLLECTION_REVISION_CHECK="$ROOT/supabase/checks/catalogue_collection_revision_read_only.sql"
COLLECTION_REVISION_POST="$ROOT/supabase/checks/catalogue_collection_revision_backfill_read_only.sql"
COLLECTION_MEMBER_REVISION_MIGRATION="$ROOT/supabase/migrations/202612310022_collection_member_revision_read_model.sql"
COLLECTION_MEMBER_REVISION_TESTS="$ROOT/supabase/tests/collection_member_revision_read_model_regression.sql"
COLLECTION_MEMBER_REVISION_CHECK="$ROOT/supabase/checks/collection_member_revision_read_model_read_only.sql"
COLLECTION_REVISION_EDITOR_MIGRATION="$ROOT/supabase/migrations/202612310023_catalogue_collection_revision_editor.sql"
COLLECTION_REVISION_EDITOR_TESTS="$ROOT/supabase/tests/catalogue_collection_revision_editor_regression.sql"
COLLECTION_REVISION_EDITOR_CHECK="$ROOT/supabase/checks/catalogue_collection_revision_editor_read_only.sql"
PUBLIC_RATINGS_MIGRATION="$ROOT/supabase/migrations/202612310024_experience_public_ratings.sql"
PUBLIC_RATINGS_TESTS="$ROOT/supabase/tests/experience_public_ratings_regression.sql"
PUBLIC_RATINGS_CHECK="$ROOT/supabase/checks/experience_public_ratings_read_only.sql"
PUBLIC_REVIEWS_MIGRATION="$ROOT/supabase/migrations/202612310025_experience_public_reviews.sql"
PUBLIC_REVIEWS_TESTS="$ROOT/supabase/tests/experience_public_reviews_regression.sql"
PUBLIC_REVIEWS_CHECK="$ROOT/supabase/checks/experience_public_reviews_read_only.sql"
PROPOSAL_MIGRATION="$ROOT/supabase/migrations/202612310026_structured_experience_proposals.sql"
PROPOSAL_TESTS="$ROOT/supabase/tests/structured_experience_proposals_regression.sql"
PROPOSAL_CHECK="$ROOT/supabase/checks/structured_experience_proposals_read_only.sql"
SUBMISSION_LIFECYCLE_CHECK="$ROOT/supabase/checks/catalogue_submission_lifecycle_read_only.sql"
SUBMISSION_LIFECYCLE_MIGRATION="$ROOT/supabase/migrations/202612310027_catalogue_submission_lifecycle.sql"
SUBMISSION_LIFECYCLE_TESTS="$ROOT/supabase/tests/catalogue_submission_lifecycle_regression.sql"
NOMINATION_MIGRATION="$ROOT/supabase/migrations/202612310028_official_city_nominations.sql"
NOMINATION_CHECK="$ROOT/supabase/checks/official_city_nominations_read_only.sql"
NOMINATION_TESTS="$ROOT/supabase/tests/official_city_nominations_regression.sql"
DB="stc_catalogue_fixture"

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "A running Docker engine is needed for this isolated test."
  echo "Do not substitute your main Supabase database."
  exit 1
fi
for file in "$FIXTURE" "$REWARDS" "$UNDO" "$RETURN" "$MIGRATION" "$TESTS" "$DRAFT" "$PUBLISH" "$CITY_MIGRATION" "$CITY_TESTS" "$ADMIN_BOOTSTRAP" "$DRAFT_EDITOR_TESTS" "$EDITORIAL_MIGRATION" "$EDITORIAL_TESTS" "$SUBMISSION_MIGRATION" "$SUBMISSION_TESTS" "$SUBMISSION_PREFLIGHT" "$NOTIFICATION_FIXTURE" "$NOTIFICATION_MIGRATION" "$NOTIFICATION_TESTS" "$PUBLISHED_EDIT_MIGRATION" "$PUBLISHED_EDIT_TESTS" "$PUBLISHED_EDIT_CHECK" "$LIFECYCLE_MIGRATION" "$LIFECYCLE_TESTS" "$LIFECYCLE_CHECK" "$COLLECTION_DRAFT_MIGRATION" "$COLLECTION_DRAFT_TESTS" "$COLLECTION_DRAFT_CHECK" "$COLLECTION_EDITORIAL_MIGRATION" "$COLLECTION_EDITORIAL_TESTS" "$COLLECTION_EDITORIAL_CHECK" "$COLLECTION_MANAGEMENT_MIGRATION" "$COLLECTION_MANAGEMENT_TESTS" "$COLLECTION_MANAGEMENT_CHECK" "$COLLECTION_REVISION_MIGRATION" "$COLLECTION_REVISION_TESTS" "$COLLECTION_REVISION_CHECK" "$COLLECTION_REVISION_POST" "$COLLECTION_MEMBER_REVISION_MIGRATION" "$COLLECTION_MEMBER_REVISION_TESTS" "$COLLECTION_MEMBER_REVISION_CHECK" "$COLLECTION_REVISION_EDITOR_MIGRATION" "$COLLECTION_REVISION_EDITOR_TESTS" "$COLLECTION_REVISION_EDITOR_CHECK" "$PUBLIC_RATINGS_MIGRATION" "$PUBLIC_RATINGS_TESTS" "$PUBLIC_RATINGS_CHECK" "$PUBLIC_REVIEWS_MIGRATION" "$PUBLIC_REVIEWS_TESTS" "$PUBLIC_REVIEWS_CHECK" "$PROPOSAL_MIGRATION" "$PROPOSAL_TESTS" "$PROPOSAL_CHECK" "$SUBMISSION_LIFECYCLE_CHECK" "$SUBMISSION_LIFECYCLE_MIGRATION" "$SUBMISSION_LIFECYCLE_TESTS" "$NOMINATION_MIGRATION" "$NOMINATION_CHECK" "$NOMINATION_TESTS"; do
  if [[ ! -f "$file" ]]; then
    echo "Missing test input: $file"
    exit 1
  fi
done

# A unique ephemeral password, isolated network, no host ports, no project env
# variables, no host database mounts. The container is removed on exit.
PASSWORD="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
CID=""
cleanup() {
  if [[ -n "$CID" ]]; then
    docker rm -f "$CID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
echo "Starting isolated PostgreSQL 17 container (may download the image)..."
CID="$(docker run --rm -d --network none \
  --name "stc-catalogue-fixture-$$-$RANDOM" \
  -e POSTGRES_DB="$DB" -e POSTGRES_PASSWORD="$PASSWORD" \
  postgres:17-alpine)"
unset PASSWORD

READY=0
for ((attempt=1; attempt<=60; attempt++)); do
  # The TCP probe only checks loopback inside this container, not the host.
  if docker exec "$CID" pg_isready -h 127.0.0.1 -U postgres -d "$DB" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
if [[ "$READY" != 1 ]]; then
  echo "Disposable database did not initialize."
  docker logs "$CID" --tail 30 >&2 || true
  exit 1
fi

run_sql() {
  docker exec -i "$CID" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$1"
}
echo "Creating synthetic legacy schema..."
run_sql "$FIXTURE"
echo "Applying original rewards and memory-return SQL from the repository..."
run_sql "$REWARDS"
run_sql "$UNDO"
run_sql "$RETURN"
echo "Applying the actual catalogue migration in the disposable database..."
run_sql "$MIGRATION"
echo "Running permission and historical-data regression assertions..."
run_sql "$TESTS"
echo "Checking guarded first-collection draft with synthetic matches..."
run_inline() {
  docker exec -i "$CID" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$DB"
}
expect_draft_failure() {
  local expected="$1" output
  if output="$(run_sql "$DRAFT" 2>&1)"; then
    echo "FAIL: draft unexpectedly succeeded." >&2
    exit 1
  fi
  if [[ "$output" != *"$expected"* ]]; then
    printf '%s\n' "$output" >&2
    echo "FAIL: unexpected draft error." >&2
    exit 1
  fi
  echo "PASS: draft refused $expected"
}
run_inline <<'SQL'
-- Tests only: supplement the minimal fixture to match the real city columns.
alter table public.cities add column country text;
insert into public.cities(name,country) values
  ('Barcelona','Spain'), ('Paris','France'), ('Rome','Italy'),
  ('Tokyo','Japan'), ('Sydney','Australia');
insert into public.activities(city_id,title,publication_status)
select c.id, v.title, 'published'
from (values
  ('Barcelona','Admire the Sagrada Família'),
  ('Paris','See the Eiffel Tower sparkle'),
  ('Rome','Explore the Colosseum'),
  ('Tokyo','Explore Senso-ji Temple')
) as v(city_name,title)
join public.cities c on c.name = v.city_name;
SQL

expect_draft_failure "Expected exactly one published match for Walk across the Sydney Harbour Bridge"
run_inline <<'SQL'
do $$
begin
  if exists (select 1 from public.catalogue_collections
             where id = 'a137cf05-f6f1-4ff7-864b-71b042a5bac9') then
    raise exception 'FAIL: partial draft survived a missing match';
  end if;
end;
$$;
insert into public.activities(city_id,title,publication_status)
select id,'Walk across the Sydney Harbour Bridge','published'
from public.cities where name='Sydney';
insert into public.activities(id,city_id,title,publication_status)
select 'c274597f-42d9-4d25-80bf-93eb43dc4786',id,'Explore Senso-ji Temple','published'
from public.cities where name='Tokyo';
SQL

expect_draft_failure "Expected exactly one published match for Explore Senso-ji Temple"
run_inline <<'SQL'
do $$
begin
  if exists (select 1 from public.catalogue_collections
             where id = 'a137cf05-f6f1-4ff7-864b-71b042a5bac9') then
    raise exception 'FAIL: partial draft survived an ambiguous match';
  end if;
end;
$$;
-- Retain the duplicate as archived; only published matches are eligible.
update public.activities set publication_status='archived'
where id='c274597f-42d9-4d25-80bf-93eb43dc4786';
SQL

application_counts() {
  docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" <<'SQL'
select jsonb_build_object(
  'cities',(select count(*) from public.cities),
  'activities',(select count(*) from public.activities),
  'completions',(select count(*) from public.completions),
  'list_activities',(select count(*) from public.list_activities),
  'community_posts',(select count(*) from public.community_posts),
  'travel_plan_activities',(select count(*) from public.travel_plan_activities),
  'point_transactions',(select count(*) from public.point_transactions),
  'user_saved_collections',(select count(*) from public.user_saved_collections)
)::text;
SQL
}
BEFORE_COUNTS="$(application_counts)"
run_sql "$DRAFT"
expect_draft_failure "The first collection already exists"
if [[ "$(application_counts)" != "$BEFORE_COUNTS" ]]; then
  echo "FAIL: draft changed existing application row counts." >&2
  exit 1
fi

run_inline <<'SQL'
do $$
declare
  v_id uuid := 'a137cf05-f6f1-4ff7-864b-71b042a5bac9';
  v_titles text[];
begin
  if not exists (
    select 1 from public.catalogue_collections
    where id=v_id and title='Five Iconic Landmarks'
      and publication_status='draft' and verification_status='unverified'
      and verified_at is null and verified_by is null and created_by is null
  ) then
    raise exception 'FAIL: collection is not an unverified draft';
  end if;
  select array_agg(a.title order by ca.position) into v_titles
  from public.catalogue_collection_activities ca
  join public.activities a on a.id=ca.activity_id
  where ca.collection_id=v_id and a.publication_status='published';
  if v_titles is distinct from array[
      'Admire the Sagrada Família','See the Eiffel Tower sparkle',
      'Explore the Colosseum','Explore Senso-ji Temple',
      'Walk across the Sydney Harbour Bridge'
    ]::text[] or (select count(*) from public.catalogue_collection_activities
      where collection_id=v_id) <> 5 then
    raise exception 'FAIL: collection does not contain exactly five ordered canonical links';
  end if;
end;
$$;

set role anon;
do $$
begin
  if exists (select 1 from public.catalogue_collections
             where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9')
     or exists (select 1 from public.catalogue_collection_activities
             where collection_id='a137cf05-f6f1-4ff7-864b-71b042a5bac9') then
    raise exception 'FAIL: anonymous reader saw an unpublished draft';
  end if;
end;
$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
begin
  if exists (select 1 from public.catalogue_collections
             where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9')
     or exists (select 1 from public.catalogue_collection_activities
             where collection_id='a137cf05-f6f1-4ff7-864b-71b042a5bac9') then
    raise exception 'FAIL: member saw an unpublished draft';
  end if;
  begin
    insert into public.user_saved_collections(user_id,collection_id)
    values (auth.uid(),'a137cf05-f6f1-4ff7-864b-71b042a5bac9');
    raise exception 'FAIL: member saved an unpublished draft';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $$
begin
  if not exists (select 1 from public.catalogue_collections
                 where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9')
     or (select count(*) from public.catalogue_collection_activities
         where collection_id='a137cf05-f6f1-4ff7-864b-71b042a5bac9') <> 5 then
    raise exception 'FAIL: catalogue editor cannot review draft';
  end if;
end;
$$;
reset role;
SQL
echo "PASS: first collection draft safeguards and visibility"
echo "Checking guarded publication of the first collection..."
expect_publication_failure() {
  local expected="$1" output
  if output="$(run_sql "$PUBLISH" 2>&1)"; then
    echo "FAIL: publication unexpectedly succeeded." >&2
    exit 1
  fi
  if [[ "$output" != *"$expected"* ]]; then
    printf '%s\n' "$output" >&2
    echo "FAIL: unexpected publication error." >&2
    exit 1
  fi
  echo "PASS: publication refused $expected"
}
run_inline <<'SQL'
update public.catalogue_collection_activities set position=6
where collection_id='a137cf05-f6f1-4ff7-864b-71b042a5bac9' and position=5;
SQL
expect_publication_failure "Collection membership or order changed for Walk across the Sydney Harbour Bridge"
run_inline <<'SQL'
do $$
begin
  if not exists (select 1 from public.catalogue_collections
                 where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9'
                   and publication_status='draft') then
    raise exception 'FAIL: modified draft was published';
  end if;
end;
$$;
update public.catalogue_collection_activities set position=5
where collection_id='a137cf05-f6f1-4ff7-864b-71b042a5bac9' and position=6;
SQL
BEFORE_COUNTS="$(application_counts)"
run_sql "$PUBLISH"
expect_publication_failure "Expected the original unverified draft"
if [[ "$(application_counts)" != "$BEFORE_COUNTS" ]]; then
  echo "FAIL: publication changed existing application row counts." >&2
  exit 1
fi
run_inline <<'SQL'
set role anon;
do $$
begin
  if not exists (select 1 from public.catalogue_collections
    where id='a137cf05-f6f1-4ff7-864b-71b042a5bac9'
      and publication_status='published' and verification_status='unverified'
      and verified_at is null and verified_by is null)
    or (select count(*) from public.catalogue_collection_activities
        where collection_id='a137cf05-f6f1-4ff7-864b-71b042a5bac9')<>5 then
    raise exception 'FAIL: publication is not discoverable or altered verification';
  end if;
end;
$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
declare
  v_id uuid := 'a137cf05-f6f1-4ff7-864b-71b042a5bac9';
  v_saved_count integer := (select count(*) from public.list_activities);
  v_completed_count integer := (select count(*) from public.completions where user_id=auth.uid());
begin
  if (select count(*) from public.catalogue_collection_activities where collection_id=v_id)<>5 then
    raise exception 'FAIL: member cannot see all published collection links';
  end if;
  insert into public.user_saved_collections(user_id,collection_id) values(auth.uid(),v_id);
  if (select count(*) from public.list_activities)<>v_saved_count
    or (select count(*) from public.completions where user_id=auth.uid())<>v_completed_count then
    raise exception 'FAIL: saving a published collection affected individual saves or completions';
  end if;
  begin
    perform public.confirm_collection_completion(v_id);
    raise exception using errcode='XX000',message='FAIL: incomplete new collection confirmed';
  exception when raise_exception then
    if SQLERRM <> 'Complete every experience in this collection before confirming it.' then
      raise;
    end if;
  end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists(select 1 from public.user_saved_collections
    where collection_id='a137cf05-f6f1-4ff7-864b-71b042a5bac9') then
    raise exception 'FAIL: another account can see the new collection save';
  end if;
end;
$$;
reset role;
SQL
echo "PASS: first collection publication safeguards and independent saving"
echo "Creating synthetic city-list fixture with existing completion..."
run_inline <<'SQL'
insert into public.cities(id,name,country) values
 ('84000000-0000-4000-8000-000000000001','Official List Fixture City','Fixture Country'),
 ('84000000-0000-4000-8000-000000000002','Empty Fixture City','Fixture Country');
insert into public.activities(id,city_id,title,publication_status) values
 ('85000000-0000-4000-8000-000000000001','84000000-0000-4000-8000-000000000001','Official fixture item A','published'),
 ('85000000-0000-4000-8000-000000000002','84000000-0000-4000-8000-000000000001','Official fixture item B','published'),
 ('85000000-0000-4000-8000-000000000003','84000000-0000-4000-8000-000000000001','Unpublished fixture item','draft');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.complete_experience('85000000-0000-4000-8000-000000000001');
reset role;
SQL
BEFORE_CITY_COUNTS="$(application_counts)"
echo "Applying the official city completion migration to the disposable database..."
run_sql "$CITY_MIGRATION"
if [[ "$(application_counts)" != "$BEFORE_CITY_COUNTS" ]]; then
  echo "FAIL: official city migration changed existing application row counts." >&2
  exit 1
fi
run_sql "$CITY_TESTS"
echo "Checking the owner-only first administrator bootstrap in the disposable fixture..."
run_inline <<'SQL'
-- TEST ONLY: previous regressions seeded an administrator. Clear the synthetic
-- role table after those tests to model the live unassigned foundation.
delete from public.catalogue_admins;
alter table public.profiles add column username text;
update public.profiles set username=case id
  when '00000000-0000-4000-8000-000000000001' then 'fixture-founder'
  when '00000000-0000-4000-8000-000000000002' then 'fixture-member'
  else 'fixture-editor' end;
SQL
run_admin_bootstrap() {
  local account_id="$1" username="$2"
  sed -e "s/v_target_user_id uuid := null;/v_target_user_id uuid := '$account_id';/" \
      -e "s/v_expected_username text := '';/v_expected_username text := '$username';/" "$ADMIN_BOOTSTRAP" | run_inline
}
expect_admin_bootstrap_failure() {
  local expected="$1"
  shift
  local output
  if output="$("$@" 2>&1)"; then
    echo "FAIL: administrator bootstrap unexpectedly succeeded." >&2
    exit 1
  fi
  if [[ "$output" != *"$expected"* ]]; then
    printf '%s\n' "$output" >&2
    echo "FAIL: unexpected administrator bootstrap error." >&2
    exit 1
  fi
  echo "PASS: administrator bootstrap refused $expected"
}
expect_admin_bootstrap_failure "Choose the intended first administrator" run_sql "$ADMIN_BOOTSTRAP"
expect_admin_bootstrap_failure "The account ID and exact username do not match" run_admin_bootstrap "00000000-0000-4000-8000-000000000001" "fixture-member"
run_inline <<'SQL'
do $$
begin
  if exists(select 1 from public.catalogue_admins) then
    raise exception 'FAIL: invalid bootstrap created a role';
  end if;
end;
$$;
SQL
BEFORE_ADMIN_COUNTS="$(application_counts)"
run_admin_bootstrap "00000000-0000-4000-8000-000000000001" "fixture-founder"
expect_admin_bootstrap_failure "An administrator already exists" run_admin_bootstrap "00000000-0000-4000-8000-000000000002" "fixture-member"
if [[ "$(application_counts)" != "$BEFORE_ADMIN_COUNTS" ]]; then
  echo "FAIL: administrator bootstrap changed pre-existing application counts." >&2
  exit 1
fi
run_inline <<'SQL'
do $$
begin
  if (select count(*) from public.catalogue_admins)<>1
    or not exists(select 1 from public.catalogue_admins where user_id='00000000-0000-4000-8000-000000000001' and created_by is null)
    then raise exception 'FAIL: wrong first administrator'; end if;
end;
$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if public.is_catalogue_admin() or exists(select 1 from public.catalogue_admins) then
    raise exception 'FAIL: ordinary member has administrator access';
  end if;
  begin
    insert into public.catalogue_admins(user_id) values(auth.uid());
    raise exception 'FAIL: ordinary member self-granted administrator';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
begin
  if not public.is_catalogue_admin() or (select count(*) from public.catalogue_admins)<>1 then
    raise exception 'FAIL: approved account lacks administrator access';
  end if;
  begin
    insert into public.catalogue_admins(user_id) values('00000000-0000-4000-8000-000000000003');
    raise exception 'FAIL: administrator could directly grant another account';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$
begin
  if public.is_catalogue_admin() then raise exception 'FAIL: anonymous administrator access'; end if;
end;
$$;
reset role;
SQL
echo "PASS: guarded first administrator setup and account authorization"
echo "Checking private catalogue draft creation and editing..."
run_sql "$DRAFT_EDITOR_TESTS"
echo "Applying catalogue editorial workflow in the disposable database..."
BEFORE_EDITORIAL_COUNTS="$(application_counts)"
run_sql "$EDITORIAL_MIGRATION"
if [[ "$(application_counts)" != "$BEFORE_EDITORIAL_COUNTS" ]]; then
  echo "FAIL: editorial migration changed existing application counts." >&2
  exit 1
fi
run_sql "$EDITORIAL_TESTS"
echo "Applying member catalogue submission workflow in the disposable database..."
BEFORE_SUBMISSION_COUNTS="$(application_counts)"
run_sql "$SUBMISSION_PREFLIGHT"
run_sql "$SUBMISSION_MIGRATION"
if [[ "$(application_counts)" != "$BEFORE_SUBMISSION_COUNTS" ]]; then
  echo "FAIL: submission migration changed existing application counts." >&2
  exit 1
fi
run_sql "$SUBMISSION_PREFLIGHT"
run_sql "$SUBMISSION_TESTS"
echo "Creating synthetic legacy notification schema..."
run_sql "$NOTIFICATION_FIXTURE"
notification_snapshot() {
  docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" <<'SQL'
select jsonb_build_object(
  'notifications',(select jsonb_agg(to_jsonb(n)-'catalogue_submission_id' order by n.id) from public.notifications n),
  'submissions',(select jsonb_agg(to_jsonb(s) order by s.id) from public.catalogue_submissions s)
)::text;
SQL
}
echo "Applying catalogue submission notifications in the disposable database..."
BEFORE_NOTIFICATION_COUNTS="$(application_counts)"
BEFORE_NOTIFICATION_ROWS="$(notification_snapshot)"
run_sql "$NOTIFICATION_MIGRATION"
if [[ "$(application_counts)" != "$BEFORE_NOTIFICATION_COUNTS" ||
      "$(notification_snapshot)" != "$BEFORE_NOTIFICATION_ROWS" ]]; then
  echo "FAIL: notification migration changed pre-existing catalogue or notification data." >&2
  exit 1
fi
run_sql "$NOTIFICATION_TESTS"
echo "Applying published catalogue corrections in the disposable database..."
BEFORE_EDIT_COUNTS="$(application_counts)"
BEFORE_EDIT_ROWS="$(notification_snapshot)"
published_edit_fingerprint() {
  local output fingerprint
  output="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$PUBLISHED_EDIT_CHECK")" || {
    echo "FAIL: published correction read-only snapshot query failed." >&2
    return 1
  }
  fingerprint="$(printf '%s\n' "$output" | grep -F 'Exact aggregate fingerprints (unchanged across migration)|')" || {
    echo "FAIL: published correction fingerprint row not found." >&2
    return 1
  }
  printf '%s\n' "$fingerprint"
}
BEFORE_EDIT_FINGERPRINT="$(published_edit_fingerprint)"
run_sql "$PUBLISHED_EDIT_MIGRATION"
AFTER_EDIT_FINGERPRINT="$(published_edit_fingerprint)"
if [[ "$(application_counts)" != "$BEFORE_EDIT_COUNTS" ||
      "$(notification_snapshot)" != "$BEFORE_EDIT_ROWS" ||
      "$AFTER_EDIT_FINGERPRINT" != "$BEFORE_EDIT_FINGERPRINT" ]]; then
  echo "FAIL: published corrections migration modified existing application data." >&2
  exit 1
fi
run_sql "$PUBLISHED_EDIT_TESTS"
echo "Applying catalogue archive and restore workflow in the disposable database..."
lifecycle_fingerprint() {
  local output fingerprint
  output="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$LIFECYCLE_CHECK")" || {
    echo "FAIL: lifecycle read-only snapshot query failed." >&2
    return 1
  }
  fingerprint="$(printf '%s\n' "$output" | grep -F 'Exact aggregate fingerprints (unchanged across migration)|')" || {
    echo "FAIL: lifecycle fingerprint row not found." >&2
    return 1
  }
  printf '%s\n' "$fingerprint"
}
BEFORE_LIFECYCLE_COUNTS="$(application_counts)"
BEFORE_LIFECYCLE_FINGERPRINT="$(lifecycle_fingerprint)"
run_sql "$LIFECYCLE_MIGRATION"
AFTER_LIFECYCLE_FINGERPRINT="$(lifecycle_fingerprint)"
if [[ "$(application_counts)" != "$BEFORE_LIFECYCLE_COUNTS" ||
      "$AFTER_LIFECYCLE_FINGERPRINT" != "$BEFORE_LIFECYCLE_FINGERPRINT" ]]; then
  echo "FAIL: lifecycle migration modified existing application or audit data." >&2
  exit 1
fi
run_sql "$LIFECYCLE_TESTS"
echo "Applying private collection draft workflow in the disposable database..."
BEFORE_COLLECTION_DRAFT_COUNTS="$(application_counts)"
BEFORE_COLLECTION_DRAFT_FINGERPRINT="$(lifecycle_fingerprint)"
run_sql "$COLLECTION_DRAFT_CHECK"
run_sql "$COLLECTION_DRAFT_MIGRATION"
run_sql "$COLLECTION_DRAFT_CHECK"
if [[ "$(application_counts)" != "$BEFORE_COLLECTION_DRAFT_COUNTS" ||
      "$(lifecycle_fingerprint)" != "$BEFORE_COLLECTION_DRAFT_FINGERPRINT" ]]; then
  echo "FAIL: collection draft migration modified existing application or audit data." >&2
  exit 1
fi
run_sql "$COLLECTION_DRAFT_TESTS"
echo "Applying collection verification and publication workflow in the disposable database..."
BEFORE_COLLECTION_EDITORIAL_COUNTS="$(application_counts)"
BEFORE_COLLECTION_EDITORIAL_FINGERPRINT="$(lifecycle_fingerprint)"
run_sql "$COLLECTION_EDITORIAL_CHECK"
run_sql "$COLLECTION_EDITORIAL_MIGRATION"
run_sql "$COLLECTION_EDITORIAL_CHECK"
if [[ "$(application_counts)" != "$BEFORE_COLLECTION_EDITORIAL_COUNTS" ||
      "$(lifecycle_fingerprint)" != "$BEFORE_COLLECTION_EDITORIAL_FINGERPRINT" ]]; then
  echo "FAIL: collection editorial migration modified existing application or audit data." >&2
  exit 1
fi
run_sql "$COLLECTION_EDITORIAL_TESTS"
echo "Applying audited published collection management in the disposable database..."
BEFORE_COLLECTION_MANAGEMENT_COUNTS="$(application_counts)"
BEFORE_COLLECTION_MANAGEMENT_FINGERPRINT="$(lifecycle_fingerprint)"
run_sql "$COLLECTION_MANAGEMENT_CHECK"
run_sql "$COLLECTION_MANAGEMENT_MIGRATION"
run_sql "$COLLECTION_MANAGEMENT_CHECK"
if [[ "$(application_counts)" != "$BEFORE_COLLECTION_MANAGEMENT_COUNTS" ||
      "$(lifecycle_fingerprint)" != "$BEFORE_COLLECTION_MANAGEMENT_FINGERPRINT" ]]; then
  echo "FAIL: collection management migration modified existing application or audit data." >&2
  exit 1
fi
run_sql "$COLLECTION_MANAGEMENT_TESTS"
echo "Checking revision migration refuses the intentional empty legacy fixture..."
if revision_failure="$(run_sql "$COLLECTION_REVISION_MIGRATION" 2>&1)"; then
  echo "FAIL: revision migration accepted an empty published checklist." >&2
  exit 1
fi
if [[ "$revision_failure" != *"Resolve empty, unordered or unavailable published checklists before enabling revisions."* ]]; then
  printf '%s\n' "$revision_failure" >&2
  exit 1
fi
echo "PASS: revision migration refused the intentional empty legacy collection."
# Earlier synthetic regression deliberately inserted an empty published collection.
# Archive just that synthetic fixture using the real management workflow before
# taking the revision migration baseline; never silently repair live data.
run_inline <<'SQL'
do $$
begin
  if not exists(select 1 from public.catalogue_collections where id='50000000-0000-4000-8000-000000000002' and title='Other collection' and publication_status='published')
    or exists(select 1 from public.catalogue_collection_activities where collection_id='50000000-0000-4000-8000-000000000002')
    or exists(select 1 from public.user_saved_collections where collection_id='50000000-0000-4000-8000-000000000002') then
    raise exception 'FAIL: unexpected synthetic empty collection';
  end if;
end;
$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.manage_catalogue_collection('50000000-0000-4000-8000-000000000002','archive',
  public.read_catalogue_collection_management_review('50000000-0000-4000-8000-000000000002'),null,'Archive intentional empty synthetic fixture')->>'success';
reset role;
SQL
echo "Applying collection revision and earned achievement foundation in the disposable database..."
revision_management_fingerprint() {
  local result
  result="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$COLLECTION_REVISION_CHECK")"
  printf '%s\n' "$result" | grep -F 'Collection management audit fingerprint (unchanged across migration)|'
}
BEFORE_COLLECTION_REVISION_COUNTS="$(application_counts)"
BEFORE_COLLECTION_REVISION_FINGERPRINT="$(lifecycle_fingerprint)"
BEFORE_MANAGEMENT_AUDIT_FINGERPRINT="$(revision_management_fingerprint)"
run_sql "$COLLECTION_REVISION_CHECK"
run_sql "$COLLECTION_REVISION_MIGRATION"
run_sql "$COLLECTION_REVISION_CHECK"
run_sql "$COLLECTION_REVISION_POST"
if [[ "$(application_counts)" != "$BEFORE_COLLECTION_REVISION_COUNTS" ||
      "$(lifecycle_fingerprint)" != "$BEFORE_COLLECTION_REVISION_FINGERPRINT" ||
      "$(revision_management_fingerprint)" != "$BEFORE_MANAGEMENT_AUDIT_FINGERPRINT" ]]; then
  echo "FAIL: collection revision migration modified pre-existing application or audit data." >&2
  exit 1
fi
run_sql "$COLLECTION_REVISION_TESTS"
echo "Applying protected member revision read model in the disposable database..."
member_revision_fingerprint() {
  local result
  result="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$COLLECTION_MEMBER_REVISION_CHECK")"
  printf '%s\n' "$result" | grep -E '^(Exact revision and achievement fingerprints \(unchanged across migration\)|Collection management audit fingerprint \(unchanged across migration\))\|'
}
BEFORE_MEMBER_REVISION_COUNTS="$(application_counts)"
BEFORE_MEMBER_REVISION_HISTORY="$(lifecycle_fingerprint)"
BEFORE_MEMBER_REVISION_FINGERPRINT="$(member_revision_fingerprint)"
run_sql "$COLLECTION_MEMBER_REVISION_CHECK"
run_sql "$COLLECTION_MEMBER_REVISION_MIGRATION"
run_sql "$COLLECTION_MEMBER_REVISION_CHECK"
if [[ "$(application_counts)" != "$BEFORE_MEMBER_REVISION_COUNTS" ||
      "$(lifecycle_fingerprint)" != "$BEFORE_MEMBER_REVISION_HISTORY" ||
      "$(member_revision_fingerprint)" != "$BEFORE_MEMBER_REVISION_FINGERPRINT" ]]; then
  echo "FAIL: member revision read model migration modified existing data." >&2
  exit 1
fi
run_sql "$COLLECTION_MEMBER_REVISION_TESTS"
echo "Applying audited published checklist revision editor in the disposable database..."
BEFORE_REVISION_EDITOR_COUNTS="$(application_counts)"
BEFORE_REVISION_EDITOR_HISTORY="$(lifecycle_fingerprint)"
BEFORE_REVISION_EDITOR_FINGERPRINT="$(member_revision_fingerprint)"
run_sql "$COLLECTION_REVISION_EDITOR_CHECK"
run_sql "$COLLECTION_REVISION_EDITOR_MIGRATION"
run_sql "$COLLECTION_REVISION_EDITOR_CHECK"
if [[ "$(application_counts)" != "$BEFORE_REVISION_EDITOR_COUNTS" ||
      "$(lifecycle_fingerprint)" != "$BEFORE_REVISION_EDITOR_HISTORY" ||
      "$(member_revision_fingerprint)" != "$BEFORE_REVISION_EDITOR_FINGERPRINT" ]]; then
  echo "FAIL: published checklist editor migration modified existing data." >&2
  exit 1
fi
run_sql "$COLLECTION_REVISION_EDITOR_TESTS"
echo "Applying opt-in public experience rating foundation in the disposable database..."
# Synthetic legacy fixture did not model the actual private journal rating
# column. Add sample private ratings before taking the comparison baseline.
run_inline <<'SQL'
alter table public.completions add column if not exists rating integer;
update public.completions set rating=4 where rating is null;
SQL
BEFORE_PUBLIC_RATINGS_COUNTS="$(application_counts)"
BEFORE_PUBLIC_RATINGS_HISTORY="$(lifecycle_fingerprint)"
BEFORE_PUBLIC_RATINGS_REVISION="$(member_revision_fingerprint)"
private_rating_fingerprint() {
  local result
  result="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$PUBLIC_RATINGS_CHECK")"
  printf '%s\n' "$result" | grep -F 'Private memory rating and completion identity baseline|'
}
BEFORE_PRIVATE_RATING="$(private_rating_fingerprint)"
run_sql "$PUBLIC_RATINGS_CHECK"
run_sql "$PUBLIC_RATINGS_MIGRATION"
run_sql "$PUBLIC_RATINGS_CHECK"
if [[ "$(application_counts)" != "$BEFORE_PUBLIC_RATINGS_COUNTS" ||
      "$(lifecycle_fingerprint)" != "$BEFORE_PUBLIC_RATINGS_HISTORY" ||
      "$(member_revision_fingerprint)" != "$BEFORE_PUBLIC_RATINGS_REVISION" ||
      "$(private_rating_fingerprint)" != "$BEFORE_PRIVATE_RATING" ]]; then
  echo "FAIL: public rating migration modified existing application, revision, or memory data." >&2
  exit 1
fi
run_sql "$PUBLIC_RATINGS_TESTS"
echo "Applying opt-in written experience reviews and report/moderation foundation in the disposable database..."
# Seed a deliberately opted-in public score and two private memories BEFORE
# migration so the no-backfill/fingerprint checks are not merely empty-table tests.
run_inline <<'SQL'
insert into public.activities(id,city_id,title,publication_status)
values ('99100000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Fixture written review experience','published'),
       ('99100000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Fixture written review draft','draft');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.complete_experience('99100000-0000-4000-8000-000000000001');
update public.completions set rating=2,story='Private journal one: never a public review'
  where user_id=auth.uid() and activity_id='99100000-0000-4000-8000-000000000001';
select public.save_public_experience_rating('99100000-0000-4000-8000-000000000001',1);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select public.complete_experience('99100000-0000-4000-8000-000000000001');
update public.completions set rating=4,story='Private journal two: no public contribution'
  where user_id=auth.uid() and activity_id='99100000-0000-4000-8000-000000000001';
reset role;
SQL
review_check_snapshot() {
  docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$PUBLIC_REVIEWS_CHECK"
}
BEFORE_PUBLIC_REVIEWS="$(review_check_snapshot)"
printf '%s\n' "$BEFORE_PUBLIC_REVIEWS"
run_sql "$PUBLIC_REVIEWS_MIGRATION"
AFTER_PUBLIC_REVIEWS="$(review_check_snapshot)"
printf '%s\n' "$AFTER_PUBLIC_REVIEWS"
if [[ "$(printf '%s\n' "$BEFORE_PUBLIC_REVIEWS" | grep -v '^Written review and moderation workflow metadata|')" != \
      "$(printf '%s\n' "$AFTER_PUBLIC_REVIEWS" | grep -v '^Written review and moderation workflow metadata|')" ]]; then
  echo "FAIL: written review migration modified an existing baseline, rating or permission fingerprint." >&2
  exit 1
fi
run_sql "$PUBLIC_REVIEWS_TESTS"
echo "Applying structured experience proposals in the disposable database..."
proposal_check_snapshot() {
  docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$PROPOSAL_CHECK"
}
BEFORE_PROPOSALS="$(proposal_check_snapshot)"
printf '%s\n' "$BEFORE_PROPOSALS"
run_sql "$PROPOSAL_MIGRATION"
AFTER_PROPOSALS="$(proposal_check_snapshot)"
printf '%s\n' "$AFTER_PROPOSALS"
if [[ "$(printf '%s\n' "$BEFORE_PROPOSALS" | grep -v '^Structured proposal RPC metadata|')" != \
      "$(printf '%s\n' "$AFTER_PROPOSALS" | grep -v '^Structured proposal RPC metadata|')" ]]; then
  echo "FAIL: structured proposal migration changed existing data or protected workflow metadata." >&2
  exit 1
fi
run_sql "$PROPOSAL_TESTS"
# Live SQL Editor preserved CRLF line endings in the legacy review function.
# Reproduce that exact representation in the disposable fixture. Only normalize
# CRLF to LF for the body comparison; never ignore other whitespace/code changes.
run_inline <<'SQL'
do $line_endings$
declare
  v_oid regprocedure:='public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)'::regprocedure;
  v_definition text;
  v_source text;
  v_crlf text;
begin
  select pg_get_functiondef(p.oid),p.prosrc into v_definition,v_source from pg_proc p where p.oid=v_oid;
  if md5(replace(v_source,chr(13)||chr(10),chr(10))) is distinct from '2354d42334024477ff2c6d32ae357fca' then
    raise exception 'FAIL: unexpected legacy review body before line-ending fixture';
  end if;
  v_crlf:=replace(replace(v_source,chr(13)||chr(10),chr(10)),chr(10),chr(13)||chr(10));
  execute replace(v_definition,v_source,v_crlf);
  if (select md5(prosrc) from pg_proc where oid=v_oid) is distinct from '4103df8d91b2087f05a4b064ff237fd9' then
    raise exception 'FAIL: could not reproduce live CRLF review body';
  end if;
end;
$line_endings$;
SQL
echo "Applying submission withdrawal and explicit approval routes in the disposable database..."
submission_lifecycle_snapshot() {
  docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SUBMISSION_LIFECYCLE_CHECK"
}
BEFORE_SUBMISSION_LIFECYCLE="$(submission_lifecycle_snapshot)"
printf '%s\n' "$BEFORE_SUBMISSION_LIFECYCLE"
run_sql "$SUBMISSION_LIFECYCLE_MIGRATION"
AFTER_SUBMISSION_LIFECYCLE="$(submission_lifecycle_snapshot)"
printf '%s\n' "$AFTER_SUBMISSION_LIFECYCLE"
if [[ "$(printf '%s\n' "$BEFORE_SUBMISSION_LIFECYCLE" | grep -v '^Submission withdrawal, dismissal and approval route metadata|')" != \
      "$(printf '%s\n' "$AFTER_SUBMISSION_LIFECYCLE" | grep -v '^Submission withdrawal, dismissal and approval route metadata|')" ]]; then
  echo "FAIL: submission lifecycle migration changed existing row values or protected permissions." >&2
  exit 1
fi
run_inline <<'SQL'
do $check$
begin
  if exists(select 1 from public.catalogue_submissions where approval_action is not null or dismissed_at is not null) then
    raise exception 'FAIL: submission lifecycle migration invented a legacy approval route or dismissal';
  end if;
end;
$check$;
SQL
run_sql "$SUBMISSION_LIFECYCLE_TESTS"
echo "Applying official city-list nominations in the disposable database..."
official_nomination_snapshot() {
  docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$NOMINATION_CHECK"
}
BEFORE_NOMINATIONS="$(official_nomination_snapshot)"
printf '%s\n' "$BEFORE_NOMINATIONS"
run_sql "$NOMINATION_MIGRATION"
AFTER_NOMINATIONS="$(official_nomination_snapshot)"
printf '%s\n' "$AFTER_NOMINATIONS"
if [[ "$(printf '%s\n' "$BEFORE_NOMINATIONS" | grep -v '^Official nomination and event workflow metadata|')" != \
      "$(printf '%s\n' "$AFTER_NOMINATIONS" | grep -v '^Official nomination and event workflow metadata|')" ]]; then
  echo "FAIL: nomination migration changed existing data or protected editorial permissions." >&2
  exit 1
fi
run_inline <<'SQL'
do $check$
begin
  if exists(select 1 from public.catalogue_official_nominations) or exists(select 1 from public.catalogue_official_nomination_events) then
    raise exception 'FAIL: nomination migration invented historical requests';
  end if;
end;
$check$;
SQL
run_sql "$NOMINATION_TESTS"
echo "Applying official nomination notifications in the disposable database..."
NOMINATION_NOTIFY_CHECK="$ROOT/supabase/checks/official_nomination_notifications_read_only.sql"
BEFORE_NOMINATION_NOTIFY="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$NOMINATION_NOTIFY_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010029_official_nomination_notifications.sql"
AFTER_NOMINATION_NOTIFY="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$NOMINATION_NOTIFY_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_NOMINATION_NOTIFY" | grep -v '^Notification security and workflow metadata|')" != "$(printf '%s\n' "$AFTER_NOMINATION_NOTIFY" | grep -v '^Notification security and workflow metadata|')" ]]; then
  echo "FAIL: nomination notification migration changed protected baseline." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/official_nomination_notifications_regression.sql"
echo "Preparing the synthetic geographic fixture for scoped administration..."
# The live cities.country column was already NOT NULL before stage 030.
# Only the disposable legacy fixture needs its missing country values filled.
run_inline <<'SQL'
update public.cities set country='Fixture Country' where country is null;
alter table public.cities alter column country set not null;
SQL
echo "Applying the scoped catalogue administrator foundation in the disposable database..."
SCOPED_ADMIN_CHECK="$ROOT/supabase/checks/scoped_admin_foundation_read_only.sql"
BEFORE_SCOPED_ADMIN="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_ADMIN_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010030_scoped_catalogue_admin_foundation.sql"
AFTER_SCOPED_ADMIN="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_ADMIN_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_SCOPED_ADMIN" | grep -v '^04 New scope foundation metadata|')" != "$(printf '%s\n' "$AFTER_SCOPED_ADMIN" | grep -v '^04 New scope foundation metadata|')" ]]; then
  echo "FAIL: stage 030 changed protected application rows, routine definitions or existing permissions." >&2
  exit 1
fi
run_sql "$ROOT/supabase/checks/scoped_admin_foundation_postflight.sql"
run_sql "$ROOT/supabase/tests/scoped_catalogue_admin_foundation_regression.sql"
echo "Applying geographically scoped experience editorial permissions..."
SCOPED_EDITORIAL_CHECK="$ROOT/supabase/checks/scoped_experience_editorial_read_only.sql"
BEFORE_SCOPED_EDITORIAL="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_EDITORIAL_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010031_scoped_catalogue_experience_editorial.sql"
AFTER_SCOPED_EDITORIAL="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_EDITORIAL_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_SCOPED_EDITORIAL" | grep -v '^04 Scoped editorial workflow metadata|')" != "$(printf '%s\n' "$AFTER_SCOPED_EDITORIAL" | grep -v '^04 Scoped editorial workflow metadata|')" ]]; then
  echo "FAIL: scoped editorial migration altered protected application data or unrelated security metadata." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/scoped_catalogue_experience_editorial_regression.sql"
echo "Applying geographically scoped request review permissions..."
SCOPED_REVIEW_CHECK="$ROOT/supabase/checks/scoped_submission_nomination_review_read_only.sql"
BEFORE_SCOPED_REVIEW="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_REVIEW_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010032_scoped_catalogue_submission_nomination_review.sql"
AFTER_SCOPED_REVIEW="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_REVIEW_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_SCOPED_REVIEW" | grep -v '^04 Scoped request review metadata|')" != "$(printf '%s\n' "$AFTER_SCOPED_REVIEW" | grep -v '^04 Scoped request review metadata|')" ]]; then
  echo "FAIL: scoped review migration altered protected application data or unrelated security metadata." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/scoped_catalogue_submission_nomination_review_regression.sql"
echo "Applying geographically targeted catalogue notifications..."
SCOPED_NOTIFICATION_CHECK="$ROOT/supabase/checks/scoped_catalogue_notifications_read_only.sql"
BEFORE_SCOPED_NOTIFICATION="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_NOTIFICATION_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010033_scoped_catalogue_notifications.sql"
AFTER_SCOPED_NOTIFICATION="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SCOPED_NOTIFICATION_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_SCOPED_NOTIFICATION" | grep -v '^04 Scoped notification metadata|')" != "$(printf '%s\n' "$AFTER_SCOPED_NOTIFICATION" | grep -v '^04 Scoped notification metadata|')" ]]; then
  echo "FAIL: scoped notification migration altered protected application data or unrelated security metadata." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/scoped_catalogue_notifications_regression.sql"
echo "Applying optional canonical region foundation..."
REGION_CHECK="$ROOT/supabase/checks/catalogue_region_foundation_read_only.sql"
BEFORE_REGION="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$REGION_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010034_catalogue_region_foundation.sql"
AFTER_REGION="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$REGION_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_REGION" | grep -v '^04 Regional foundation metadata|')" != "$(printf '%s\n' "$AFTER_REGION" | grep -v '^04 Regional foundation metadata|')" ]]; then
  echo "FAIL: region foundation altered protected application data or unrelated security metadata." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/catalogue_region_foundation_regression.sql"
echo "Applying narrow administrator management read contracts..."
ADMIN_READ_CHECK="$ROOT/supabase/checks/catalogue_admin_management_reads_read_only.sql"
BEFORE_ADMIN_READ="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$ADMIN_READ_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010035_catalogue_admin_management_reads.sql"
AFTER_ADMIN_READ="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$ADMIN_READ_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_ADMIN_READ" | grep -v '^04 Administrator management read metadata|')" != "$(printf '%s\n' "$AFTER_ADMIN_READ" | grep -v '^04 Administrator management read metadata|')" ]]; then
  echo "FAIL: administrator read migration altered protected data or existing permissions." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/catalogue_admin_management_reads_regression.sql"
echo "Preparing the disposable city slug column to match the live schema..."
run_inline <<'SQL'
alter table public.cities add column slug text;
update public.cities set slug='fixture-'||id::text;
alter table public.cities alter column slug set not null;
alter table public.cities add unique(slug);
SQL
echo "Applying global-only canonical geography management..."
GEOGRAPHY_CHECK="$ROOT/supabase/checks/catalogue_geography_management_read_only.sql"
BEFORE_GEOGRAPHY="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$GEOGRAPHY_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010036_catalogue_geography_management.sql"
AFTER_GEOGRAPHY="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$GEOGRAPHY_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_GEOGRAPHY" | grep -v '^04 Geography management metadata|')" != "$(printf '%s\n' "$AFTER_GEOGRAPHY" | grep -v '^04 Geography management metadata|')" ]]; then
  echo "FAIL: geography management migration altered protected application data or existing permissions." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/catalogue_geography_management_regression.sql"
echo "Applying editorial ordering for official city lists..."
CITY_ORDER_CHECK="$ROOT/supabase/checks/official_city_list_order_read_only.sql"
BEFORE_CITY_ORDER="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$CITY_ORDER_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010037_official_city_list_order.sql"
AFTER_CITY_ORDER="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$CITY_ORDER_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_CITY_ORDER" | grep -v '^04 City list order metadata|')" != "$(printf '%s\n' "$AFTER_CITY_ORDER" | grep -v '^04 City list order metadata|')" ]]; then
  echo "FAIL: city list order migration altered protected data or existing permissions." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/official_city_list_order_regression.sql"
echo "Preparing the disposable Community post type column to match live schema..."
run_inline <<'SQL'
alter table public.community_posts add column if not exists post_type text not null default 'travel_story';
SQL
echo "Applying earned official city list completion and post context..."
CITY_CONTEXT_CHECK="$ROOT/supabase/checks/official_city_completion_context_read_only.sql"
BEFORE_CITY_CONTEXT="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$CITY_CONTEXT_CHECK")"
run_sql "$ROOT/supabase/migrations/202701010038_official_city_completion_context.sql"
AFTER_CITY_CONTEXT="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$CITY_CONTEXT_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_CITY_CONTEXT" | grep -v '^04 Earned city list context metadata|')" != "$(printf '%s\n' "$AFTER_CITY_CONTEXT" | grep -v '^04 Earned city list context metadata|')" ]]; then
  echo "FAIL: earned city list context migration altered protected data or existing permissions." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/official_city_completion_context_regression.sql"
echo "Preparing the disposable Community photo column to match live schema..."
run_inline <<'SQL'
alter table public.community_posts add column if not exists image_path text;
SQL
echo "Applying earned collection list contexts and explicit sharing choices..."
COLLECTION_CONTEXT_CHECK="$ROOT/supabase/checks/official_collection_completion_context_read_only.sql"
BEFORE_COLLECTION_CONTEXT="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$COLLECTION_CONTEXT_CHECK")"
run_sql "$ROOT/supabase/migrations/202701020039_official_collection_completion_context.sql"
AFTER_COLLECTION_CONTEXT="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$COLLECTION_CONTEXT_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_COLLECTION_CONTEXT" | grep -v '^04 Earned collection list context metadata|')" != "$(printf '%s\n' "$AFTER_COLLECTION_CONTEXT" | grep -v '^04 Earned collection list context metadata|')" ]]; then
  echo "FAIL: earned collection list migration altered protected application data or existing permissions." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/official_collection_completion_context_regression.sql"
echo "Preparing the real direct messaging schema and legacy message in the disposable database..."
run_sql "$ROOT/supabase/migrations/202612280017_private_messaging.sql"
run_inline <<'SQL'
insert into public.conversations(id,participant_one,participant_two)
values('84920000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
insert into public.messages(id,conversation_id,sender_id,body)
values('84920000-0000-4000-8000-000000000002','84920000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Existing private fixture message');
SQL
echo "Applying private catalogue shares..."
SHARES_CHECK="$ROOT/supabase/checks/private_catalogue_shares_read_only.sql"
BEFORE_SHARES="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SHARES_CHECK")"
run_sql "$ROOT/supabase/migrations/202701020040_private_catalogue_shares.sql"
AFTER_SHARES="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$SHARES_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_SHARES" | grep -v '^04 Private catalogue share metadata|')" != "$(printf '%s\n' "$AFTER_SHARES" | grep -v '^04 Private catalogue share metadata|')" ]]; then
  echo "FAIL: private catalogue share migration altered existing data or security metadata." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/private_catalogue_shares_regression.sql"
echo "Preparing the disposable travel plan logistics fixture..."
run_sql "$ROOT/supabase/tests/travel_plan_logistics_fixture.sql"
echo "Applying travel plan logistics and atomic mixed itinerary ordering..."
LOGISTICS_CHECK="$ROOT/supabase/checks/travel_plan_logistics_read_only.sql"
BEFORE_LOGISTICS="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$LOGISTICS_CHECK")"
run_sql "$ROOT/supabase/migrations/202701020041_travel_plan_logistics.sql"
AFTER_LOGISTICS="$(docker exec -i "$CID" psql -X -Atq -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$LOGISTICS_CHECK")"
if [[ "$(printf '%s\n' "$BEFORE_LOGISTICS" | grep -v '^04 Travel plan logistics metadata|')" != "$(printf '%s\n' "$AFTER_LOGISTICS" | grep -v '^04 Travel plan logistics metadata|')" ]]; then
  echo "FAIL: travel plan logistics migration altered existing data or security metadata." >&2
  exit 1
fi
run_sql "$ROOT/supabase/tests/travel_plan_logistics_regression.sql"
echo "PASS: disposable catalogue migration test completed."
echo "No main database connection was made."
