#!/usr/bin/env bash
# Test the actual Community photo policy in a disposable PostgreSQL database.
# The fixture mimics storage metadata and foldername, not the full Storage API.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FIXTURE="$ROOT/supabase/tests/catalogue_fixture.sql"
MIGRATION="$ROOT/supabase/migrations/202612300011_community_post_photo_access.sql"
if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "A running Docker engine is required. Never substitute the main Supabase database."
  exit 1
fi
[[ -f "$FIXTURE" && -f "$MIGRATION" ]]
PASSWORD="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
CID=""
cleanup() {
  if [[ -n "$CID" ]]; then docker rm -f "$CID" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
DB=stc_community_photo_fixture
CID="$(docker run --rm -d --network none --name "stc-photo-fixture-$$-$RANDOM" -e POSTGRES_DB="$DB" -e POSTGRES_PASSWORD="$PASSWORD" postgres:17-alpine)"
unset PASSWORD
READY=0
for ((attempt=1; attempt<=60; attempt++)); do
  if docker exec "$CID" pg_isready -h 127.0.0.1 -U postgres -d "$DB" >/dev/null 2>&1; then READY=1; break; fi
  sleep 1
done
[[ "$READY" == 1 ]] || { echo "Disposable database did not initialize."; exit 1; }
run_sql() { docker exec -i "$CID" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$DB"; }

run_sql < "$FIXTURE"
run_sql <<'SQL'
alter table public.community_posts add column image_path text;
create schema storage;
create table storage.objects (bucket_id text not null, name text not null, primary key(bucket_id,name));
create function storage.foldername(text) returns text[] language sql immutable as $$
  select (string_to_array($1, '/'))[1:cardinality(string_to_array($1,'/'))-1]
$$;
grant usage on schema storage to authenticated, anon;
grant execute on function storage.foldername(text) to authenticated, anon;
grant select on storage.objects to authenticated, anon;
alter table storage.objects enable row level security;
create policy "Users can view their own memory photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'memory-photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- A is public, B is a non-follower, C follows A, D is private.
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000004');
insert into public.profiles(id,is_public) values ('00000000-0000-4000-8000-000000000004',false);
insert into public.profile_follows(follower_id,followed_id) values
  ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001');
insert into storage.objects(bucket_id,name)
select 'memory-photos','00000000-0000-4000-8000-000000000001/' || path
from unnest(array['community/public.jpg','community/followers.jpg','community/private.jpg','community/unattached.jpg','journal/private.jpg','community/forged.jpg']) as paths(path);
insert into storage.objects values
  ('memory-photos','00000000-0000-4000-8000-000000000004/community/private-profile.jpg'),
  ('other-bucket','00000000-0000-4000-8000-000000000001/community/public.jpg');
insert into public.community_posts(author_id,visibility,image_path)
select '00000000-0000-4000-8000-000000000001', visibility, '00000000-0000-4000-8000-000000000001/' || path
from (values ('public','community/public.jpg'),('followers','community/followers.jpg'),('private','community/private.jpg'),('public','journal/private.jpg')) as p(visibility,path);
-- B deliberately references A's unshared photo; it cannot grant B access.
insert into public.community_posts(author_id,visibility,image_path) values
 ('00000000-0000-4000-8000-000000000002','public','00000000-0000-4000-8000-000000000001/community/forged.jpg'),
 ('00000000-0000-4000-8000-000000000004','public','00000000-0000-4000-8000-000000000004/community/private-profile.jpg');
SQL
run_sql < "$MIGRATION"
run_sql <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if (select array_agg(name order by name) from storage.objects) is distinct from
    array['00000000-0000-4000-8000-000000000001/community/public.jpg'] then
    raise exception 'Non-follower must see only public Community photo';
  end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $$
begin
  if (select array_agg(name order by name) from storage.objects) is distinct from array[
    '00000000-0000-4000-8000-000000000001/community/followers.jpg',
    '00000000-0000-4000-8000-000000000001/community/public.jpg'] then
    raise exception 'Follower must see public and followers-only photos, nothing else';
  end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
begin
  if (select count(*) from storage.objects) <> 6 then raise exception 'Owner photo read rule was changed'; end if;
end $$;
-- Deleting the public post removes the basis for new reads by other members.
delete from public.community_posts where image_path = '00000000-0000-4000-8000-000000000001/community/public.jpg';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists (select 1 from storage.objects) then raise exception 'Removed post still grants photo access'; end if;
end $$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$
begin
  if exists (select 1 from storage.objects) then raise exception 'Anonymous photo access'; end if;
end $$;
reset role;
SQL
echo "PASS: Community photo access policy checks (disposable PostgreSQL)."
echo "No main database connection was made."
