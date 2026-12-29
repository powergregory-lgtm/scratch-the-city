-- Let a user undo a completed experience and return it to their default bucket list.
create or replace function public.undo_experience_completion(p_activity_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_completion_id uuid;
  v_list_id uuid;
  v_count integer;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to manage your memories.';
  end if;

  select id into v_completion_id
  from public.completions
  where user_id = v_user_id and activity_id = p_activity_id
  for update;

  if v_completion_id is null then
    raise exception 'This experience is not in your Memories.';
  end if;

  -- Reverse points awarded for this completion and its scratch reward.
  delete from public.point_transactions
  where user_id = v_user_id and source_id = v_completion_id;

  delete from public.completions where id = v_completion_id;

  select id into v_list_id
  from public.user_lists
  where user_id = v_user_id and is_default = true
  limit 1;

  if v_list_id is null then
    insert into public.user_lists (user_id, name, is_default)
    values (v_user_id, 'My Bucket List', true)
    returning id into v_list_id;
  end if;

  insert into public.list_activities (list_id, activity_id)
  values (v_list_id, p_activity_id)
  on conflict (list_id, activity_id) do nothing;

  select count(*) into v_count
  from public.completions where user_id = v_user_id;

  delete from public.user_badges ub
  using public.badge_catalog bc
  where ub.badge_key = bc.badge_key
    and ub.user_id = v_user_id
    and bc.threshold > v_count;

  return jsonb_build_object('success', true, 'returned_to_list', true);
end;
$$;

grant execute on function public.undo_experience_completion(uuid) to authenticated;
