-- Allow signed-in users to read and record their own completed experiences.
-- Row Level Security policies in the initial schema restrict rows by auth.uid().

grant select, insert on public.completions to authenticated;
