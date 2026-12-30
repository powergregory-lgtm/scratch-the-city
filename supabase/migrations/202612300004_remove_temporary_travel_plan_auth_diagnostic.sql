-- Remove the temporary authentication diagnostic helper used during Travel Plan creation troubleshooting.
drop function if exists public.debug_travel_plan_auth();

notify pgrst, 'reload schema';
