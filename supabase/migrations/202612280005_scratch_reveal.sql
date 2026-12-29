-- Persist whether a completed experience has been revealed in Memories.
alter table public.completions
  add column if not exists revealed_at timestamptz;

-- Users can reveal only their own memories; RLS policies still enforce ownership.
grant update on public.completions to authenticated;
