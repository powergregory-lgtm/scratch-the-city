-- TEST ONLY. Supplement the disposable catalogue fixture to match the
-- live notification columns, foreign keys, permissions and existing types.
-- The legacy fixture uses a composite travel membership key; add the real
-- app's surrogate UUID for notification foreign keys at this stage.
alter table public.travel_plan_members add column id uuid not null default gen_random_uuid();
alter table public.travel_plan_members add constraint fixture_plan_member_id_key unique(id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  notification_type text not null check(notification_type in (
    'new_follower','travel_plan_invitation','community_comment','community_like'
  )),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  plan_id uuid references public.travel_plans(id) on delete cascade,
  travel_plan_member_id uuid references public.travel_plan_members(id) on delete cascade,
  plan_name text,
  post_id uuid references public.community_posts(id) on delete cascade
);
create index notifications_recipient_created_idx on public.notifications(recipient_id,created_at desc);
create index notifications_community_post_idx on public.notifications(post_id) where post_id is not null;
create index notifications_travel_plan_member_idx on public.notifications(travel_plan_member_id) where travel_plan_member_id is not null;
alter table public.notifications enable row level security;
revoke all on public.notifications from public,anon,authenticated;
grant select on public.notifications to authenticated;
grant update(read_at) on public.notifications to authenticated;
create policy "Users can view their own notifications" on public.notifications for select using(auth.uid()=recipient_id);
create policy "Users can mark their own notifications read" on public.notifications for update using(auth.uid()=recipient_id) with check(auth.uid()=recipient_id);

-- Representative historic notifications. No synthetic member or notification
-- record is sent to the main Supabase project.
insert into public.notifications(id,recipient_id,actor_id,notification_type,created_at,read_at)
  values('91000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','new_follower',
    '2026-01-01 12:00:00+00','2026-01-01 13:00:00+00');
insert into public.notifications(id,recipient_id,actor_id,notification_type,post_id,created_at,read_at)
  select '91000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','community_comment',id,
    '2026-01-02 12:00:00+00','2026-01-02 13:00:00+00' from public.community_posts order by id limit 1;
insert into public.notifications(id,recipient_id,actor_id,notification_type,post_id,created_at)
  select '91000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','community_like',id,
    '2026-01-03 12:00:00+00' from public.community_posts order by id limit 1;
insert into public.notifications(id,recipient_id,actor_id,notification_type,plan_id,travel_plan_member_id,plan_name,created_at)
  select '91000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','travel_plan_invitation',plan_id,id,
    'Fixture trip','2026-01-04 12:00:00+00' from public.travel_plan_members order by plan_id,user_id limit 1;
do $check$
begin
  if (select count(*) from public.notifications)<>4 then raise exception 'FAIL: historic notification fixture could not be seeded'; end if;
end;
$check$;
