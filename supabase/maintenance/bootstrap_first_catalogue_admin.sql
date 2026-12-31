-- SCRATCH THE CITY - one-time, owner-operated first global catalogue admin setup.
-- DO NOT run until the disposable test has passed and you identify the intended
-- account using supabase/checks/catalogue_admin_candidates_read_only.sql.
-- Edit BOTH values below in the SQL Editor; do not commit real account IDs.
-- Nothing in this script grants a client role new table privileges.

begin;

lock table public.catalogue_admins in share row exclusive mode;

do $bootstrap$
declare
  v_target_user_id uuid := null;
  v_expected_username text := '';
  v_client_role text;
begin
  if v_target_user_id is null or length(trim(v_expected_username))=0 then
    raise exception 'Choose the intended first administrator ID and exact username first.';
  end if;

  if current_user in ('anon','authenticated','service_role') then
    raise exception 'Use the project owner SQL Editor, never the application client.';
  end if;

  if exists (select 1 from public.catalogue_admins) then
    raise exception 'An administrator already exists. This first-admin setup must not be repeated.';
  end if;

  if not exists (
    select 1 from public.profiles p
    join auth.users u on u.id=p.id
    where p.id=v_target_user_id and p.username=v_expected_username
  ) then
    raise exception 'The account ID and exact username do not match an existing profile.';
  end if;

  if not exists(select 1 from pg_catalog.pg_class c
    where c.oid='public.catalogue_admins'::regclass and c.relrowsecurity) then
    raise exception 'Administrator role table RLS is not enabled.';
  end if;

  foreach v_client_role in array array['anon','authenticated'] loop
    if has_table_privilege(v_client_role,'public.catalogue_admins','INSERT,UPDATE,DELETE,TRUNCATE')
      or has_any_column_privilege(v_client_role,'public.catalogue_admins','INSERT,UPDATE') then
      raise exception 'A client can modify administrator role records; stop and review grants.';
    end if;
  end loop;

  -- The first global admin is explicitly approved by the project owner.
  -- created_by is intentionally NULL for this one-time owner-only bootstrap.
  insert into public.catalogue_admins(user_id,created_by)
    values(v_target_user_id,null);

  if (select count(*) from public.catalogue_admins)<>1 then
    raise exception 'First administrator setup did not produce exactly one role record.';
  end if;
end;
$bootstrap$;

-- Review the single assigned account. No email, password or token.
select ca.user_id,p.username,ca.created_at
from public.catalogue_admins ca
join public.profiles p on p.id=ca.user_id;

commit;
