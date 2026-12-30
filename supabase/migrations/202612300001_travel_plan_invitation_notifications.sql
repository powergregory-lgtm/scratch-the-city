-- Add in-app notifications for pending Travel Plan invitations.
-- The database trigger creates notifications securely when an owner invites a member.

alter table public.notifications
  drop constraint if exists notifications_notification_type_check;

alter table public.notifications
  add constraint notifications_notification_type_check
  check (notification_type in ('new_follower', 'travel_plan_invitation'));

alter table public.notifications
  add column if not exists plan_id uuid references public.travel_plans(id) on delete cascade,
  add column if not exists travel_plan_member_id uuid references public.travel_plan_members(id) on delete cascade,
  add column if not exists plan_name text;

create index if not exists notifications_travel_plan_member_idx
  on public.notifications (travel_plan_member_id)
  where travel_plan_member_id is not null;

create or replace function public.notify_travel_plan_invitation()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  invited_plan_name text;
begin
  select p.name into invited_plan_name
  from public.travel_plans p
  where p.id = new.plan_id;

  insert into public.notifications (
    recipient_id,
    actor_id,
    notification_type,
    plan_id,
    travel_plan_member_id,
    plan_name
  )
  values (
    new.user_id,
    new.invited_by,
    'travel_plan_invitation',
    new.plan_id,
    new.id,
    coalesce(invited_plan_name, 'Shared Travel Plan')
  );

  return new;
end;
$function$;

drop trigger if exists travel_plan_invitation_notification on public.travel_plan_members;
create trigger travel_plan_invitation_notification
  after insert on public.travel_plan_members
  for each row
  when (new.status = 'pending')
  execute function public.notify_travel_plan_invitation();

-- Pending invitees can read the basic plan details needed to review their invitation.
drop policy if exists "Pending invitees can view their invited travel plans" on public.travel_plans;
create policy "Pending invitees can view their invited travel plans"
  on public.travel_plans for select to authenticated
  using (
    exists (
      select 1
      from public.travel_plan_members m
      where m.plan_id = travel_plans.id
        and m.user_id = auth.uid()
        and m.status = 'pending'
    )
  );

-- Invitees may decline their own pending invitations; owners retain their existing removal permission.
drop policy if exists "Invited users can decline their pending invitations" on public.travel_plan_members;
create policy "Invited users can decline their pending invitations"
  on public.travel_plan_members for delete to authenticated
  using (user_id = auth.uid() and status = 'pending');

grant select on public.notifications to authenticated;
notify pgrst, 'reload schema';
