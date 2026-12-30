-- TEMPORARY diagnostic: report the authenticated request context for Travel Plan debugging.
-- Remove this function and its grant after the issue is resolved.

create or replace function public.debug_travel_plan_auth()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $function$
  select jsonb_build_object(
    'auth_uid', auth.uid(),
    'auth_role', auth.role(),
    'jwt_sub', nullif(current_setting('request.jwt.claim.sub', true), ''),
    'jwt_role', nullif(current_setting('request.jwt.claim.role', true), '')
  );
$function$;

revoke all on function public.debug_travel_plan_auth() from public;
grant execute on function public.debug_travel_plan_auth() to authenticated;

notify pgrst, 'reload schema';
