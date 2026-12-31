-- STC: richer moderated proposals for every signed-in member.
-- Apply only after disposable regression, main read-only preflight and backup.
-- Reuse the existing suggestion workflow and existing optional columns.
-- No contributor/owner grant, disclosure, automatic approval, or row backfill.
begin;

do $check$
begin
  if to_regprocedure('public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)') is null
    or to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)') is null
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)') and prosecdef)
    or not exists(select 1 from pg_proc where oid=to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)') and prosecdef)
    or has_function_privilege('anon',to_regprocedure('public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)'),'EXECUTE')
    or has_function_privilege('anon',to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)'),'EXECUTE')
    or not exists(select 1 from pg_index where indexrelid=to_regclass('public.activities_published_city_title_key') and indisunique and indisvalid)
    or not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.catalogue_submissions')
      and tgname='catalogue_submission_notify' and tgenabled='O' and not tgisinternal) then
    raise exception 'Deploy the guarded submission, duplicate and notification workflows first.';
  end if;
  if current_user in ('anon','authenticated')
    or not exists(select 1 from pg_class c where c.oid=to_regclass('public.catalogue_submissions')
      and c.relrowsecurity and not c.relforcerowsecurity
      and (pg_get_userbyid(c.relowner)=current_user or exists(select 1 from pg_roles r
        where r.rolname=current_user and (r.rolsuper or r.rolbypassrls))))
    or has_table_privilege('anon','public.catalogue_submissions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('anon','public.catalogue_submissions','SELECT,INSERT,UPDATE')
    or has_table_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE')
    or not has_table_privilege('authenticated','public.catalogue_submissions','SELECT') then
    raise exception 'Unexpected submission permissions. Run as the authorized database owner.';
  end if;
end;
$check$;

create function public.save_catalogue_experience_proposal(
  p_city_id uuid, p_title text, p_description text, p_website_url text,
  p_category text, p_address text, p_estimated_minutes integer,
  p_submission_id uuid default null, p_expected_updated_at timestamptz default null
)
returns jsonb language plpgsql security definer set search_path=''
as $proposal$
declare
  v_user uuid:=auth.uid();
  v_category text:=nullif(btrim(coalesce(p_category,'')),'');
  v_address text:=nullif(btrim(coalesce(p_address,'')),'');
  v_website text:=nullif(btrim(coalesce(p_website_url,'')),'');
  v_result jsonb;
  v_id uuid;
  v_row public.catalogue_submissions%rowtype;
begin
  if v_user is null then raise exception using errcode='42501',message='Sign in to submit an experience.'; end if;
  if v_category is not null and v_category not in ('Adventure','Culture','Food & Drink','Iconic View','Neighbourhood','Outdoors') then
    raise exception 'Choose an existing catalogue category, or leave it blank.';
  end if;
  if coalesce(char_length(v_address),0)>240 then
    raise exception 'Enter an address of at most 240 characters, or leave it blank.';
  end if;
  if p_estimated_minutes is not null and p_estimated_minutes not between 1 and 10080 then
    raise exception 'Enter a duration of 1–10,080 minutes, or leave it blank.';
  end if;
  -- This text field is not fetched on the server. Require HTTP(S) and reject
  -- credentials in the authority, whitespace, control characters, backslashes.
  if v_website is not null and (v_website !~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'
      or strpos(substring(v_website from '(?i)^https?://([^/?#]+)'),'@')>0
      or strpos(v_website,chr(92))>0 or v_website ~ '[[:cntrl:]]') then
    raise exception 'Enter a valid http:// or https:// website, or leave it blank.';
  end if;

  -- One transaction; the existing RPC owns authentication, city, title,
  -- content, state, optimistic-token and normalized per-user duplicate checks.
  -- Its advisory/row lock is held until this outer transaction completes.
  -- Both legacy and structured clients share the same duplicate protection.
  v_result:=public.save_catalogue_suggestion(p_city_id,p_title,p_description,v_website,p_submission_id,p_expected_updated_at);
  if v_result->>'success' is distinct from 'true' then raise exception 'Could not save the experience proposal.'; end if;
  v_id:=(v_result->'submission'->>'id')::uuid;
  -- Do not set status again: the notification trigger is UPDATE OF status.
  -- Return the final optimistic token after the structured fields are saved.
  update public.catalogue_submissions
    set proposed_category=v_category, proposed_address=v_address, proposed_estimated_minutes=p_estimated_minutes
    where id=v_id and submitter_id=v_user and submission_type='suggestion' and status='pending'
    returning * into v_row;
  if not found then raise exception 'Could not save the experience proposal.'; end if;
  return jsonb_build_object('success',true,'submission',to_jsonb(v_row));
end;
$proposal$;

revoke all on function public.save_catalogue_experience_proposal(uuid,text,text,text,text,text,integer,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.save_catalogue_experience_proposal(uuid,text,text,text,text,text,integer,uuid,timestamptz) to authenticated;

do $check$
declare v_rpc regprocedure:='public.save_catalogue_experience_proposal(uuid,text,text,text,text,text,integer,uuid,timestamptz)'::regprocedure;
begin
  if has_function_privilege('anon',v_rpc,'EXECUTE') or not has_function_privilege('authenticated',v_rpc,'EXECUTE')
    or not exists(select 1 from pg_proc where oid=v_rpc and prosecdef and provolatile='v')
    or has_table_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_any_column_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE') then
    raise exception 'Unexpected structured proposal permissions.';
  end if;
end;
$check$;
notify pgrst,'reload schema';
commit;
