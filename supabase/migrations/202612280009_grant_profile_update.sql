-- Allow signed-in users to update their own profile.
-- Row Level Security continues to restrict updates to auth.uid() = id.
grant update on public.profiles to authenticated;
