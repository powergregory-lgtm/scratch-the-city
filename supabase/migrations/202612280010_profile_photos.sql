-- Store each explorer's profile photo in the existing private memory-photos bucket.
alter table public.profiles
  add column if not exists avatar_path text;

-- The existing memory-photos storage policies keep each user's files private
-- and restrict access to the folder matching auth.uid().
