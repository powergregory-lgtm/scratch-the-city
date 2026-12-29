-- Allow signed-in users to access their own bucket lists.
-- Row Level Security policies in the initial schema continue to restrict rows by auth.uid().

grant select, insert, update, delete on public.user_lists to authenticated;
grant select, insert, delete on public.list_activities to authenticated;
