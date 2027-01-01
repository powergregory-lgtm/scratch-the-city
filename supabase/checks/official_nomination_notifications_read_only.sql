-- STC: read-only official city-list nomination pre/postflight. Requires migration 028.
-- Compare all existing application fingerprints, including complete submission rows.
select 'Catalogue, submissions and member history row fingerprints' as section,
  jsonb_object_agg(table_name,jsonb_build_object('rows',row_count,'fingerprint',fingerprint) order by table_name) as findings
from (
  select 'cities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.cities r
  union all
  select 'activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.activities r
  union all
  select 'catalogue_submissions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_submissions r
  union all
  select 'catalogue_admins' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_admins r
  union all
  select 'catalogue_contributors' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_contributors r
  union all
  select 'notifications' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r)-'official_nomination_id' order by (to_jsonb(r)-'official_nomination_id')::text)::text,'[]')) as fingerprint from public.notifications r
  union all
  select 'catalogue_activity_edits' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_activity_edits r
  union all
  select 'user_lists' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_lists r
  union all
  select 'list_activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.list_activities r
  union all
  select 'completions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.completions r
  union all
  select 'point_transactions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.point_transactions r
  union all
  select 'user_badges' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_badges r
  union all
  select 'badge_catalog' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.badge_catalog r
  union all
  select 'user_city_visits' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_city_visits r
  union all
  select 'user_saved_cities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_saved_cities r
  union all
  select 'user_city_completions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_city_completions r
  union all
  select 'personal_experiences' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.personal_experiences r
  union all
  select 'community_posts' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.community_posts r
  union all
  select 'travel_plans' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plans r
  union all
  select 'travel_plan_areas' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plan_areas r
  union all
  select 'travel_plan_members' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plan_members r
  union all
  select 'travel_plan_activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.travel_plan_activities r
) baseline
union all
select 'Collection and public rating/review history fingerprints' as section,
  jsonb_object_agg(table_name,jsonb_build_object('rows',row_count,'fingerprint',fingerprint) order by table_name) as findings
from (
  select 'catalogue_collections' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collections r
  union all
  select 'catalogue_collection_activities' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collection_activities r
  union all
  select 'catalogue_collection_edits' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collection_edits r
  union all
  select 'user_saved_collections' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_saved_collections r
  union all
  select 'catalogue_collection_revisions' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.catalogue_collection_revisions r
  union all
  select 'user_collection_revision_achievements' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.user_collection_revision_achievements r
  union all
  select 'experience_public_ratings' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_public_ratings r
  union all
  select 'experience_rating_display_settings' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_rating_display_settings r
  union all
  select 'experience_public_reviews' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_public_reviews r
  union all
  select 'experience_review_reports' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_review_reports r
  union all
  select 'experience_review_moderation_holds' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_review_moderation_holds r
  union all
  select 'experience_review_moderation_audit' as table_name,count(*) as row_count,md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) as fingerprint from public.experience_review_moderation_audit r
) baseline
union all
select 'Catalogue duplication and submission baseline',
  jsonb_build_object(
    'published',(select count(*) from public.activities where publication_status='published'),
    'official_published',(select count(*) from public.activities where publication_status='published' and is_official_city_list),
    'nonofficial_published',(select count(*) from public.activities where publication_status='published' and not is_official_city_list),
    'submission_status_counts',(select coalesce(jsonb_agg(to_jsonb(s) order by s.submission_type,s.status),'[]'::jsonb) from (
      select submission_type,status,count(*) as count from public.catalogue_submissions group by submission_type,status) s),
    'same_member_active_duplicate_groups',(select count(*) from (
      select submitter_id,city_id,lower(btrim(regexp_replace(normalize(proposed_title,NFKC),'[[:space:]]+',' ','g'))) as title_key
      from public.catalogue_submissions where status in ('pending','under_review','changes_requested') group by 1,2,3 having count(*)>1) d),
    'active_title_groups_with_multiple_submitters',(select count(*) from (
      select city_id,lower(btrim(regexp_replace(normalize(proposed_title,NFKC),'[[:space:]]+',' ','g'))) as title_key
      from public.catalogue_submissions where status in ('pending','under_review','changes_requested') group by 1,2 having count(distinct submitter_id)>1) d),
    'published_normalized_title_duplicate_groups',(select count(*) from (
      select city_id,lower(btrim(regexp_replace(normalize(title,NFKC),'[[:space:]]+',' ','g'))) as title_key
      from public.activities where publication_status='published' group by 1,2 having count(*)>1) d)
  )
union all
select 'Existing submission security and canonical review metadata',
  jsonb_build_object(
    'sql_role',current_user,'submission_rls',(select relrowsecurity from pg_class where oid='public.catalogue_submissions'::regclass),
    'submission_force_rls',(select relforcerowsecurity from pg_class where oid='public.catalogue_submissions'::regclass),
    'submission_owner',(select pg_get_userbyid(relowner) from pg_class where oid='public.catalogue_submissions'::regclass),
    'published_title_index_valid',exists(select 1 from pg_index where indexrelid=to_regclass('public.activities_published_city_title_key') and indisunique and indisvalid),
    'anon_read',has_any_column_privilege('anon','public.catalogue_submissions','SELECT'),
    'authenticated_read',has_table_privilege('authenticated','public.catalogue_submissions','SELECT'),
    'anon_mutate',has_table_privilege('anon','public.catalogue_submissions','INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('anon','public.catalogue_submissions','INSERT,UPDATE'),
    'authenticated_mutate',has_table_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated','public.catalogue_submissions','INSERT,UPDATE'),
    'policies',(select jsonb_agg(to_jsonb(p) order by p.policyname) from pg_policies p where schemaname='public' and tablename='catalogue_submissions'),
    'triggers',(select jsonb_agg(jsonb_build_object('name',tgname,'enabled',tgenabled,'definition',pg_get_triggerdef(oid)) order by tgname)
      from pg_trigger where tgrelid='public.catalogue_submissions'::regclass and not tgisinternal),
    'legacy_rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,
      'fingerprint',case when p.oid is not null and x.name<>'review_catalogue_submission' then md5(pg_get_functiondef(p.oid)) end,
      'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
      'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
      from (values('save_catalogue_suggestion','public.save_catalogue_suggestion(uuid,text,text,text,uuid,timestamptz)'),
        ('review_catalogue_submission','public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)'),
        ('guard_catalogue_submission_fields','public.guard_catalogue_submission_fields()'),
        ('notify_catalogue_submission_transition','public.notify_catalogue_submission_transition()'),
        ('is_catalogue_contributor','public.is_catalogue_contributor()'),('is_catalogue_admin','public.is_catalogue_admin()')) x(name,signature)
        left join pg_proc p on p.oid=to_regprocedure(x.signature))
  )
union all
select 'Structured proposal RPC metadata',
  jsonb_build_object('present',p.oid is not null,'security_definer',p.prosecdef,'volatile',p.provolatile='v',
    'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
    'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end)
from (select to_regprocedure('public.save_catalogue_experience_proposal(uuid,text,text,text,text,text,integer,uuid,timestamptz)') as oid) x
left join pg_proc p on p.oid=x.oid
union all
select 'Submission withdrawal, dismissal and approval route metadata',
  jsonb_build_object(
    'columns',(select coalesce(jsonb_agg(jsonb_build_object('name',column_name,'type',data_type,'nullable',is_nullable,'default',column_default) order by column_name),'[]'::jsonb)
      from information_schema.columns where table_schema='public' and table_name='catalogue_submissions' and column_name in ('approval_action','dismissed_at')),
    'constraints',(select coalesce(jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid),'validated',convalidated) order by conname),'[]'::jsonb)
      from pg_constraint where conrelid='public.catalogue_submissions'::regclass and conname in ('catalogue_submissions_approval_action_check','catalogue_submissions_dismissed_at_check')),
    'review_fingerprint',(select md5(pg_get_functiondef(to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)')))),
    'review_body_matches_expected_previous',(select md5(replace(prosrc,chr(13)||chr(10),chr(10)))='2354d42334024477ff2c6d32ae357fca' from pg_proc where oid=to_regprocedure('public.review_catalogue_submission(uuid,timestamptz,text,text,uuid,text)')),
    'approval_routes_recorded',(select count(*) from public.catalogue_submissions s where to_jsonb(s)->>'approval_action' is not null),
    'dismissed_rows',(select count(*) from public.catalogue_submissions s where to_jsonb(s)->>'dismissed_at' is not null),
    'manage_rpc_present',p.oid is not null,'security_definer',p.prosecdef,'volatile',p.provolatile='v',
    'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
    'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end)
from (select to_regprocedure('public.manage_own_catalogue_submission(uuid,timestamptz,text)') as oid) x
left join pg_proc p on p.oid=x.oid
union all
select 'Official nomination editorial foundation',
  jsonb_build_object(
    'editorial_body_matches_repo',(select md5(replace(prosrc,chr(13)||chr(10),chr(10)))='32a3445ff2a9b56b3eca92efac735295'
      from pg_proc where oid=to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)')),
    'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,
      'fingerprint',case when p.oid is not null then md5(pg_get_functiondef(p.oid)) end,
      'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
      'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
      from (values('apply_catalogue_editorial_action','public.apply_catalogue_editorial_action(uuid,text,jsonb)'),
        ('confirm_city_completion','public.confirm_city_completion(uuid)')) x(name,signature) left join pg_proc p on p.oid=to_regprocedure(x.signature)),
    'activity_rls',(select relrowsecurity from pg_class where oid='public.activities'::regclass),
    'activity_draft_only_update',exists(select 1 from pg_policies where schemaname='public' and tablename='activities'
      and policyname='Client catalogue updates must remain private drafts' and permissive='RESTRICTIVE'),
    'client_activity_delete_or_truncate',has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE') or has_table_privilege('anon','public.activities','DELETE,TRUNCATE'),
    'eligible_published_nonofficial',(select count(*) from public.activities where publication_status='published' and not is_official_city_list),
    'verified_eligible_for_official',(select count(*) from public.activities where publication_status='published' and not is_official_city_list
      and verification_status='verified' and verified_at is not null and verified_by is not null))
union all
select 'Official nomination and event workflow metadata',
  jsonb_build_object(
    'tables',(select jsonb_agg(jsonb_build_object('name',x.name,'present',c.oid is not null,'rls',c.relrowsecurity,
      'anon_read',case when c.oid is not null then has_table_privilege('anon',c.oid,'SELECT') or has_any_column_privilege('anon',c.oid,'SELECT') end,
      'authenticated_read',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'SELECT') end,
      'anon_mutate',case when c.oid is not null then has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('anon',c.oid,'INSERT,UPDATE') end,
      'authenticated_mutate',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE') end) order by x.name)
      from (values('catalogue_official_nominations'),('catalogue_official_nomination_events')) x(name) left join pg_class c on c.oid=to_regclass('public.'||x.name)),
    'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'volatile',p.provolatile='v',
      'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
      'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
      from (values('save_official_nomination','public.save_official_nomination(uuid,text,uuid,timestamptz)'),
        ('withdraw_official_nomination','public.withdraw_official_nomination(uuid,timestamptz)'),
        ('review_official_nomination','public.review_official_nomination(uuid,timestamptz,text,text,jsonb)')) x(name,signature)
      left join pg_proc p on p.oid=to_regprocedure(x.signature)),
    'active_unique_index_valid',exists(select 1 from pg_index where indexrelid=to_regclass('public.catalogue_official_nominations_active_activity_key') and indisunique and indisvalid and indpred is not null),
    'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by tablename,policyname),'[]'::jsonb) from pg_policies p
      where schemaname='public' and tablename in ('catalogue_official_nominations','catalogue_official_nomination_events')))
union all
select 'Nomination and event history fingerprints',jsonb_build_object(
 'nominations',(select jsonb_build_object('rows',count(*),'fingerprint',md5(coalesce(jsonb_agg(to_jsonb(n) order by to_jsonb(n)::text)::text,'[]'))) from public.catalogue_official_nominations n),
 'events',(select jsonb_build_object('rows',count(*),'fingerprint',md5(coalesce(jsonb_agg(to_jsonb(e) order by to_jsonb(e)::text)::text,'[]'))) from public.catalogue_official_nomination_events e))
union all
select 'Notification security and workflow metadata',jsonb_build_object(
 'rls',(select relrowsecurity from pg_class where oid='public.notifications'::regclass),
 'force_rls',(select relforcerowsecurity from pg_class where oid='public.notifications'::regclass),
 'owner',(select pg_get_userbyid(relowner) from pg_class where oid='public.notifications'::regclass),
 'columns',(select jsonb_agg(to_jsonb(c) order by ordinal_position) from information_schema.columns c where table_schema='public' and table_name='notifications'),
 'constraints',(select jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid),'validated',convalidated) order by conname) from pg_constraint where conrelid='public.notifications'::regclass),
 'policies',(select jsonb_agg(to_jsonb(p) order by policyname) from pg_policies p where schemaname='public' and tablename='notifications'),
 'grants',(select jsonb_agg(to_jsonb(g) order by grantee,column_name,privilege_type) from information_schema.column_privileges g where table_schema='public' and table_name='notifications' and grantee in ('anon','authenticated','PUBLIC')),
 'anon_table_access',has_table_privilege('anon','public.notifications','SELECT,INSERT,UPDATE,DELETE,TRUNCATE'),
 'authenticated_table_mutation',has_table_privilege('authenticated','public.notifications','INSERT,UPDATE,DELETE,TRUNCATE'),
 'authenticated_read',has_table_privilege('authenticated','public.notifications','SELECT'),
 'mark_read',has_column_privilege('authenticated','public.notifications','read_at','UPDATE'),
 'unexpected_client_column_write',(select coalesce(jsonb_agg(a.attname order by a.attname),'[]'::jsonb) from pg_attribute a where a.attrelid='public.notifications'::regclass and a.attnum>0 and not a.attisdropped and (has_column_privilege('anon','public.notifications',a.attname,'INSERT,UPDATE') or has_column_privilege('authenticated','public.notifications',a.attname,'INSERT') or (a.attname<>'read_at' and has_column_privilege('authenticated','public.notifications',a.attname,'UPDATE')))),
 'notification_type_counts',(select coalesce(jsonb_agg(to_jsonb(t) order by notification_type),'[]'::jsonb) from (select notification_type,count(*) from public.notifications group by notification_type)t),
 'submission_trigger_fingerprint',md5(pg_get_functiondef(to_regprocedure('public.notify_catalogue_submission_transition()'))),
 'nomination_notify_rpc',to_regprocedure('public.notify_official_nomination_transition()') is not null,
 'nomination_triggers',(select coalesce(jsonb_agg(jsonb_build_object('name',tgname,'enabled',tgenabled,'definition',pg_get_triggerdef(oid)) order by tgname),'[]'::jsonb) from pg_trigger where tgrelid='public.catalogue_official_nominations'::regclass and not tgisinternal)
);
