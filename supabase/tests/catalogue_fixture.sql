-- Minimal, synthetic PostgreSQL fixture for the catalogue migration.
-- NOT the full Scratch the City/Supabase schema. Run only in the disposable
-- test container created by run_catalogue_test.sh. All IDs and rows are fake.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;

create table public.profiles (id uuid primary key references auth.users(id), is_public boolean not null);
create table public.profile_follows (follower_id uuid references auth.users(id), followed_id uuid references auth.users(id), primary key (follower_id, followed_id));
create table public.cities (id uuid primary key default gen_random_uuid(), name text not null);
create table public.activities (id uuid primary key default gen_random_uuid(), city_id uuid not null references public.cities(id) on delete cascade, title text not null);
create table public.user_lists (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), name text not null default 'My Bucket List', is_default boolean not null default true);
create table public.list_activities (list_id uuid references public.user_lists(id), activity_id uuid references public.activities(id) on delete cascade, primary key (list_id, activity_id));
create table public.completions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), activity_id uuid not null references public.activities(id) on delete cascade, story text, revealed_at timestamptz, shared_with_followers boolean not null default false, unique (user_id, activity_id));
create table public.travel_plans (id uuid primary key, owner_id uuid references auth.users(id));
create table public.travel_plan_members (plan_id uuid references public.travel_plans(id), user_id uuid references auth.users(id), primary key (plan_id, user_id));
create table public.travel_plan_areas (id uuid primary key, plan_id uuid references public.travel_plans(id));
create table public.travel_plan_activities (id uuid primary key default gen_random_uuid(), plan_id uuid not null references public.travel_plans(id), area_id uuid references public.travel_plan_areas(id), activity_id uuid not null references public.activities(id) on delete cascade, added_by uuid references auth.users(id), position integer not null default 0);
create table public.community_posts (id uuid primary key default gen_random_uuid(), author_id uuid not null references auth.users(id), activity_id uuid references public.activities(id) on delete set null, city_id uuid references public.cities(id) on delete set null, visibility text not null default 'public', title text, body text);

-- These are representative versions of the legacy helpers and policies
-- confirmed by the live preflight. The runner replaces the placeholder
-- completion RPC with the original rewards migration from the repository.
create function public.is_travel_plan_member(p_plan_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.travel_plans where id = p_plan_id and owner_id = auth.uid())
      or exists (select 1 from public.travel_plan_members where plan_id = p_plan_id and user_id = auth.uid());
$$;
create function public.is_travel_plan_owner(p_plan_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.travel_plans where id = p_plan_id and owner_id = auth.uid());
$$;
create function public.complete_experience(p_activity_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.completions (user_id, activity_id)
  values (auth.uid(), p_activity_id) on conflict (user_id, activity_id) do nothing;
  return jsonb_build_object('success', true);
end;
$$;

alter table public.cities enable row level security;
alter table public.activities enable row level security;
alter table public.user_lists enable row level security;
alter table public.list_activities enable row level security;
alter table public.completions enable row level security;
alter table public.travel_plan_activities enable row level security;
alter table public.community_posts enable row level security;
grant select on public.cities, public.activities to anon, authenticated;
grant select on public.profiles, public.profile_follows, public.travel_plan_areas to authenticated;
grant select, insert, update, delete on public.user_lists, public.community_posts, public.travel_plan_activities to authenticated;
grant select, insert, delete on public.list_activities to authenticated;
grant select, insert, update on public.completions to authenticated;
grant execute on function public.complete_experience(uuid) to anon, authenticated;
create policy "Cities are publicly readable" on public.cities for select using (true);
create policy "Activities are publicly readable" on public.activities for select using (true);
create policy "Users can view their own lists" on public.user_lists for select using (auth.uid() = user_id);
create policy "Users can view saved activities in their lists" on public.list_activities for select using (exists (select 1 from public.user_lists l where l.id = list_activities.list_id and l.user_id = auth.uid()));
create policy "Users can save activities to their own lists" on public.list_activities for insert with check (exists (select 1 from public.user_lists l where l.id = list_activities.list_id and l.user_id = auth.uid()));
create policy "Users can remove saved activities from their lists" on public.list_activities for delete using (exists (select 1 from public.user_lists l where l.id = list_activities.list_id and l.user_id = auth.uid()));
create policy "Users can view their own completions" on public.completions for select using (auth.uid() = user_id);
create policy "Followers can view shared public memories" on public.completions for select using (shared_with_followers and exists (select 1 from public.profiles p join public.profile_follows f on f.followed_id = p.id where p.id = completions.user_id and p.is_public and f.follower_id = auth.uid()));
create policy "Users can record their own completions" on public.completions for insert with check (auth.uid() = user_id);
create policy "Users can edit their own completions" on public.completions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Members can view planned experiences" on public.travel_plan_activities for select to authenticated using (public.is_travel_plan_member(plan_id));
create policy "Members can add planned experiences" on public.travel_plan_activities for insert to authenticated with check (added_by = auth.uid() and public.is_travel_plan_member(plan_id) and (area_id is null or exists (select 1 from public.travel_plan_areas a where a.id = travel_plan_activities.area_id and a.plan_id = travel_plan_activities.plan_id)));
create policy "Members can reorganise planned experiences" on public.travel_plan_activities for update to authenticated using (public.is_travel_plan_member(plan_id)) with check (public.is_travel_plan_member(plan_id) and (area_id is null or exists (select 1 from public.travel_plan_areas a where a.id = travel_plan_activities.area_id and a.plan_id = travel_plan_activities.plan_id)));
create policy "Only owners can remove planned experiences" on public.travel_plan_activities for delete to authenticated using (public.is_travel_plan_owner(plan_id));
create policy "Community visible by profile and post privacy" on public.community_posts for select using (auth.uid() = author_id or exists (select 1 from public.profiles p where p.id = community_posts.author_id and p.is_public and (community_posts.visibility = 'public' or (community_posts.visibility = 'followers' and exists (select 1 from public.profile_follows f where f.follower_id = auth.uid() and f.followed_id = community_posts.author_id)))));
create policy "Users can create their own community posts" on public.community_posts for insert with check (auth.uid() = author_id);
create policy "Users can update their own community posts" on public.community_posts for update using (auth.uid() = author_id) with check (auth.uid() = author_id);
create policy "Users can delete their own community posts" on public.community_posts for delete using (auth.uid() = author_id);

-- Simulate broad row-action defaults for future public tables; the migration
-- must explicitly narrow them. The live TRUNCATE defaults are now corrected.
alter default privileges in schema public grant select, insert, update, delete, references, trigger on tables to anon, authenticated;

insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');
insert into public.profiles select id, true from auth.users;
insert into public.cities(id, name) values ('10000000-0000-4000-8000-000000000001', 'Fixture City');
insert into public.activities(id, city_id, title) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Legacy experience A'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Legacy experience B');
insert into public.user_lists(id, user_id) values
  ('30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002');
insert into public.travel_plans(id, owner_id) values ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');
insert into public.travel_plan_members(plan_id,user_id) values ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
