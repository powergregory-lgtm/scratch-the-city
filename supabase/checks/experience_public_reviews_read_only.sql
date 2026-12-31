-- STC: read-only written review pre/postflight. Requires migration 024.
-- Pause app writes when comparing the two runs. No database changes.
select 'Catalogue and member history baseline' as section,
 jsonb_build_object(
 'cities',(select count(*) from public.cities),
 'activities',(select count(*) from public.activities),
 'published',(select count(*) from public.activities where publication_status='published'),
 'official_published',(select count(*) from public.activities where publication_status='published' and is_official_city_list),
 'completions',(select count(*) from public.completions),
 'saved_ideas',(select count(*) from public.list_activities),
 'community_posts',(select count(*) from public.community_posts),
 'travel_plan_items',(select count(*) from public.travel_plan_activities),
 'point_transactions',(select count(*) from public.point_transactions),
 'user_badges',(select count(*) from public.user_badges),
 'city_achievements',(select count(*) from public.user_city_completions),
 'collection_links',(select count(*) from public.catalogue_collection_activities),
 'saved_collections',(select count(*) from public.user_saved_collections),
 'submissions',(select count(*) from public.catalogue_submissions),
 'notifications',(select count(*) from public.notifications),
 'admins',(select count(*) from public.catalogue_admins),
 'archived',(select count(*) from public.activities where publication_status='archived'),
 'drafts',(select count(*) from public.activities where publication_status='draft'),
 'admin_activity_audit_rows',(select count(*) from public.catalogue_activity_edits)
 ) as findings
union all
select 'Exact aggregate fingerprints (unchanged across migration)',
 jsonb_build_object(
 'activity_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.activities x),
 'memory_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.completions x),
 'saved_idea_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.list_activities x),
 'post_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.community_posts x),
 'plan_item_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.travel_plan_activities x),
 'point_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.point_transactions x),
 'city_achievement_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.user_city_completions x),
 'collection_link_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.catalogue_collection_activities x),
 'saved_collection_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.user_saved_collections x),
 'submission_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.catalogue_submissions x),
 'notification_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.notifications x),
 'audit_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.catalogue_activity_edits x),
 'collection_rows',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.catalogue_collections x)
 )
union all
select 'Protected activity foundation',
 jsonb_build_object(
 'owner',pg_get_userbyid(c.relowner),'sql_role',current_user,
 'rls_enabled',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
 'published_unique_index_valid',exists(select 1 from pg_index where indexrelid=to_regclass('public.activities_published_city_title_key') and indisunique and indisvalid),
 'draft_only_update_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='activities' and policyname='Client catalogue updates must remain private drafts' and permissive='RESTRICTIVE' and cmd='UPDATE'),
 'editorial_rpc_present',to_regprocedure('public.apply_catalogue_editorial_action(uuid,text,jsonb)') is not null,
 'anon_delete_or_truncate',has_table_privilege('anon','public.activities','DELETE,TRUNCATE'),
 'authenticated_delete_or_truncate',has_table_privilege('authenticated','public.activities','DELETE,TRUNCATE')
 )
from pg_class c where c.oid='public.activities'::regclass
union all
select 'Published correction and audit permissions',
 jsonb_build_object(
 'rpc_present',p.oid is not null,'rpc_security_definer',p.prosecdef,
 'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
 'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end,
 'audit_table_present',c.oid is not null,'audit_rls',c.relrowsecurity,
 'audit_admin_read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='catalogue_activity_edits' and policyname='Catalogue administrators can read activity edit history' and cmd='SELECT'),
 'anon_audit_access',case when c.oid is not null then has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') end,
 'authenticated_audit_read',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'SELECT') end,
 'authenticated_audit_mutation',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') end
 )
from (select 1) seed
left join pg_proc p on p.oid=to_regprocedure('public.edit_published_catalogue_activity(uuid,jsonb,jsonb,text)')
left join pg_class c on c.oid=to_regclass('public.catalogue_activity_edits')
union all
select 'Published collection availability',
 jsonb_build_object(
 'published_collections',(select count(*) from public.catalogue_collections where publication_status='published'),
 'published_collection_links',(select count(*) from public.catalogue_collection_activities l join public.catalogue_collections c on c.id=l.collection_id where c.publication_status='published'),
 'unavailable_links_in_published_collections',(select count(*) from public.catalogue_collection_activities l join public.catalogue_collections c on c.id=l.collection_id join public.activities a on a.id=l.activity_id where c.publication_status='published' and a.publication_status<>'published'),
 'archive_protected_activities',(select count(distinct l.activity_id) from public.catalogue_collection_activities l join public.catalogue_collections c on c.id=l.collection_id where c.publication_status='published')
 )
union all
select 'Lifecycle and collection guard metadata',
 jsonb_build_object(
 'rpc_present',p.oid is not null,'rpc_security_definer',p.prosecdef,
 'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
 'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end,
 'collection_link_trigger',exists(select 1 from pg_trigger where tgrelid='public.catalogue_collection_activities'::regclass and tgname='catalogue_collection_link_availability' and tgenabled<>'D'),
 'collection_publication_trigger',exists(select 1 from pg_trigger where tgrelid='public.catalogue_collections'::regclass and tgname='catalogue_collection_publication_availability' and tgenabled<>'D'),
 'link_guard_client_execute',case when to_regprocedure('public.guard_published_collection_link()') is not null then has_function_privilege('authenticated',to_regprocedure('public.guard_published_collection_link()'),'EXECUTE') end,
 'publication_guard_client_execute',case when to_regprocedure('public.guard_collection_publication_links()') is not null then has_function_privilege('authenticated',to_regprocedure('public.guard_collection_publication_links()'),'EXECUTE') end
 )
from (select 1) seed left join pg_proc p on p.oid=to_regprocedure('public.apply_catalogue_lifecycle_action(uuid,text,jsonb,text)')
union all
select 'Collection draft inventory',
 jsonb_build_object(
 'collections',(select count(*) from public.catalogue_collections),
 'drafts',(select count(*) from public.catalogue_collections where publication_status='draft'),
 'unverified_editable_drafts',(select count(*) from public.catalogue_collections where publication_status='draft' and verification_status='unverified' and verified_at is null and verified_by is null),
 'published',(select count(*) from public.catalogue_collections where publication_status='published'),
 'archived',(select count(*) from public.catalogue_collections where publication_status='archived'),
 'saved_drafts',(select count(*) from public.user_saved_collections s join public.catalogue_collections c on c.id=s.collection_id where c.publication_status='draft'),
 'earned_collections',(select count(*) from public.user_saved_collections where completed_at is not null),
 'draft_unavailable_links',(select count(*) from public.catalogue_collection_activities l join public.catalogue_collections c on c.id=l.collection_id join public.activities a on a.id=l.activity_id where c.publication_status='draft' and a.publication_status<>'published'),
 'duplicate_normalized_title_groups',(select count(*) from (select lower(btrim(regexp_replace(normalize(title, NFKC),'[[:space:]]+',' ','g'))) from public.catalogue_collections group by 1 having count(*)>1) x),
 'duplicate_position_groups',(select count(*) from (select collection_id,position from public.catalogue_collection_activities group by 1,2 having count(*)>1) x)
 )
union all
select 'Collection draft workflow and client permissions',
 jsonb_build_object(
 'table_permissions',(select jsonb_agg(jsonb_build_object(
 'table',c.relname,'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
 'anon_select',has_table_privilege('anon',c.oid,'SELECT'),
 'authenticated_select',has_table_privilege('authenticated',c.oid,'SELECT'),
 'anon_mutate',has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('anon',c.oid,'INSERT,UPDATE'),
 'authenticated_mutate',has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE')
 ) order by c.relname) from pg_class c where c.oid in ('public.catalogue_collections'::regclass,'public.catalogue_collection_activities'::regclass)),
 'workflow_restrictive_policies',(select count(*) from pg_policies where schemaname='public' and tablename in ('catalogue_collections','catalogue_collection_activities') and policyname in ('Client collection inserts require workflow','Client collection updates require workflow','Client collection link inserts require workflow','Client collection link updates require workflow','Client collection link deletes require workflow') and permissive='RESTRICTIVE'),
 'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
   from (values('read_catalogue_collection_draft','public.read_catalogue_collection_draft(uuid)'),('save_catalogue_collection_draft','public.save_catalogue_collection_draft(uuid,jsonb,text,text,text,uuid[])')) x(name,signature) left join pg_proc p on p.oid=to_regprocedure(x.signature)),
 'collection_completion_present',to_regprocedure('public.confirm_collection_completion(uuid)') is not null,
 'collection_completion_anon_execute',has_function_privilege('anon','public.confirm_collection_completion(uuid)','EXECUTE'),
 'collection_completion_authenticated_execute',has_function_privilege('authenticated','public.confirm_collection_completion(uuid)','EXECUTE')
 )
union all
select 'Collection editorial workflow metadata',
 jsonb_build_object(
 'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
 from (values('read_catalogue_collection_editorial_review','public.read_catalogue_collection_editorial_review(uuid)'),('apply_catalogue_collection_editorial_action','public.apply_catalogue_collection_editorial_action(uuid,text,jsonb)')) x(name,signature) left join pg_proc p on p.oid=to_regprocedure(x.signature)),
 'verified_private_collections',(select count(*) from public.catalogue_collections where publication_status='draft' and verification_status='verified'),
 'verified_published_collections',(select count(*) from public.catalogue_collections where publication_status='published' and verification_status='verified'),
 'legacy_unverified_published',(select count(*) from public.catalogue_collections where publication_status='published' and verification_status='unverified'),
 'verified_missing_reviewer',(select count(*) from public.catalogue_collections where verification_status='verified' and (verified_at is null or verified_by is null)),
 'published_empty_collections',(select count(*) from public.catalogue_collections c where c.publication_status='published' and not exists(select 1 from public.catalogue_collection_activities l where l.collection_id=c.id))
 )
union all
select 'Collection management audit and RPC metadata',
 jsonb_build_object(
 'audit_table_present',to_regclass('public.catalogue_collection_edits') is not null,
 'audit_rls',(select relrowsecurity from pg_class where oid=to_regclass('public.catalogue_collection_edits')),
 'audit_force_rls',(select relforcerowsecurity from pg_class where oid=to_regclass('public.catalogue_collection_edits')),
 'audit_admin_read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='catalogue_collection_edits' and policyname='Catalogue administrators can read collection audit' and cmd='SELECT'),
 'anon_audit_access',(select has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE') from pg_class where oid=to_regclass('public.catalogue_collection_edits')),
 'authenticated_audit_read',(select has_table_privilege('authenticated',oid,'SELECT') from pg_class where oid=to_regclass('public.catalogue_collection_edits')),
 'authenticated_audit_mutation',(select has_table_privilege('authenticated',oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated',oid,'INSERT,UPDATE') from pg_class where oid=to_regclass('public.catalogue_collection_edits')),
 'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
 from (values('read_catalogue_collection_management_review','public.read_catalogue_collection_management_review(uuid)'),('manage_catalogue_collection','public.manage_catalogue_collection(uuid,text,jsonb,jsonb,text)')) x(name,signature) left join pg_proc p on p.oid=to_regprocedure(x.signature)),
 'save_guard_trigger',exists(select 1 from pg_trigger where tgrelid='public.user_saved_collections'::regclass and tgname='catalogue_collection_save_availability' and tgenabled<>'D'),
 'save_guard_security_definer',(select prosecdef from pg_proc where oid=to_regprocedure('public.guard_save_published_catalogue_collection()')),
 'save_guard_client_execute',(select has_function_privilege('anon',oid,'EXECUTE') or has_function_privilege('authenticated',oid,'EXECUTE') from pg_proc where oid=to_regprocedure('public.guard_save_published_catalogue_collection()'))
 )
union all
select 'Collection management audit fingerprint (unchanged across migration)',
 jsonb_build_object('rows',(select count(*) from public.catalogue_collection_edits),
 'fingerprint',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.catalogue_collection_edits x))
union all
select 'Collection revision baseline readiness',
 jsonb_build_object(
 'expected_baseline_revisions',(select count(*) from public.catalogue_collections where publication_status in ('published','archived')),
 'expected_legacy_achievements',(select count(*) from public.user_saved_collections where completed_at is not null),
 'earned_private_drafts',(select count(*) from public.user_saved_collections s join public.catalogue_collections c on c.id=s.collection_id where s.completed_at is not null and c.publication_status='draft'),
 'invalid_published_checklists',(select count(*) from (
   select c.id from public.catalogue_collections c
   left join public.catalogue_collection_activities l on l.collection_id=c.id
   left join public.activities a on a.id=l.activity_id
   where c.publication_status='published' group by c.id
   having count(l.activity_id)=0 or count(l.activity_id)<>(count(*) filter(where a.publication_status='published'))
     or count(distinct l.position)<>count(l.activity_id) or min(l.position)<>1 or max(l.position)<>count(l.activity_id)
 ) x)
 )
union all
select 'Revision tables and workflow metadata',
 jsonb_build_object(
 'tables',(select jsonb_agg(jsonb_build_object('table',x.name,'present',c.oid is not null,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
 'anon_read',case when c.oid is not null then has_table_privilege('anon',c.oid,'SELECT') end,
 'authenticated_read',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'SELECT') end,
 'anon_mutate',case when c.oid is not null then has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('anon',c.oid,'INSERT,UPDATE') end,
 'authenticated_mutate',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE') end) order by x.name)
   from (values('catalogue_collection_revisions'),('user_collection_revision_achievements')) x(name) left join pg_class c on c.oid=to_regclass('public.'||x.name)),
 'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
   from (values('confirm_collection_completion','public.confirm_collection_completion(uuid)'),('confirm_collection_revision_completion','public.confirm_collection_revision_completion(uuid,integer)')) x(name,signature) left join pg_proc p on p.oid=to_regprocedure(x.signature)),
 'admin_revision_read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='catalogue_collection_revisions' and policyname='Catalogue administrators can read collection revisions'),
 'member_achievement_read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='user_collection_revision_achievements' and policyname='Members can read their own collection revision achievements'),
 'earned_save_delete_guard',exists(select 1 from pg_policies where schemaname='public' and tablename='user_saved_collections' and policyname='Clients cannot remove earned collection saves' and permissive='RESTRICTIVE'),
 'initial_revision_trigger',exists(select 1 from pg_trigger where tgrelid='public.catalogue_collections'::regclass and tgname='collection_record_initial_revision' and tgenabled<>'D'),
 'initial_revision_trigger_client_execute',(select has_function_privilege('anon',oid,'EXECUTE') or has_function_privilege('authenticated',oid,'EXECUTE') from pg_proc where oid=to_regprocedure('public.record_initial_collection_revision()'))
 )
union all
select 'Exact revision and achievement fingerprints (unchanged across migration)',
 jsonb_build_object(
 'revision_rows',(select count(*) from public.catalogue_collection_revisions),
 'revision_fingerprint',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.catalogue_collection_revisions x),
 'achievement_rows',(select count(*) from public.user_collection_revision_achievements),
 'achievement_fingerprint',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text,'[]')) from public.user_collection_revision_achievements x),
 'latest_published_checklist_mismatches',(select count(*) from public.catalogue_collections c left join lateral (
  select rv.activity_ids from public.catalogue_collection_revisions rv where rv.collection_id=c.id order by rv.revision_number desc limit 1
 ) r on true where c.publication_status='published' and r.activity_ids is distinct from coalesce(
  (select array_agg(l.activity_id order by l.position,l.activity_id) from public.catalogue_collection_activities l where l.collection_id=c.id),array[]::uuid[]))
 )
union all
select 'Member revision read model metadata',
 jsonb_build_object(
 'present',to_regprocedure('public.read_member_collection_revisions(uuid[])') is not null,
 'security_definer',(select prosecdef from pg_proc where oid=to_regprocedure('public.read_member_collection_revisions(uuid[])')),
 'stable',(select provolatile='s' from pg_proc where oid=to_regprocedure('public.read_member_collection_revisions(uuid[])')),
 'anon_execute',(select has_function_privilege('anon',oid,'EXECUTE') from pg_proc where oid=to_regprocedure('public.read_member_collection_revisions(uuid[])')),
 'authenticated_execute',(select has_function_privilege('authenticated',oid,'EXECUTE') from pg_proc where oid=to_regprocedure('public.read_member_collection_revisions(uuid[])'))
  )
union all
select 'Published checklist revision editor metadata',
 jsonb_build_object(
 'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,
 'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
 'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end,
 'stable',p.provolatile='s') order by x.name)
 from (values('read_catalogue_collection_revision_review','public.read_catalogue_collection_revision_review(uuid,uuid[])'),
 ('revise_published_catalogue_collection','public.revise_published_catalogue_collection(uuid,jsonb,uuid[],text)')) x(name,signature)
 left join pg_proc p on p.oid=to_regprocedure(x.signature)),
 'editable_verified_published',(select count(*) from public.catalogue_collections where publication_status='published' and verification_status='verified' and verified_at is not null and verified_by is not null),
 'published_checklists_over_limit',(select count(*) from public.catalogue_collections c where c.publication_status='published' and
 (select count(*) from public.catalogue_collection_activities l where l.collection_id=c.id)>500),
 'nonconsecutive_revision_groups',(select count(*) from (select collection_id from public.catalogue_collection_revisions group by collection_id having min(revision_number)<>1 or max(revision_number)<>count(*)) x),
 'editorial_revision_rows',(select count(*) from public.catalogue_collection_revisions where source='editorial')
  )
union all
select 'Private memory rating and completion identity baseline',
 jsonb_build_object(
 'rating_column',(select jsonb_build_object('type',data_type,'nullable',is_nullable,'default',column_default)
   from information_schema.columns where table_schema='public' and table_name='completions' and column_name='rating'),
 'private_rated_memories',(select count(*) from public.completions c where to_jsonb(c)->>'rating' is not null),
 'private_unrated_memories',(select count(*) from public.completions c where to_jsonb(c)->>'rating' is null),
 'completion_identity_constraints',(select coalesce(jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid)) order by conname),'[]'::jsonb)
   from pg_constraint where conrelid='public.completions'::regclass and contype in ('p','u','f')),
 'duplicate_completion_identity_groups',(select count(*) from (select user_id,activity_id from public.completions group by user_id,activity_id having count(*)>1) x),
 'completion_rls',(select relrowsecurity from pg_class where oid='public.completions'::regclass),
 'completion_workflow_fingerprints',(select jsonb_agg(jsonb_build_object('name',p.proname,'definition_fingerprint',md5(pg_get_functiondef(p.oid))) order by p.proname)
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('complete_experience','return_experience_to_list','undo_experience_completion','reveal_memory_reward'))
 )
union all
select 'Public rating foundation and visibility metadata',
 jsonb_build_object(
 'tables',(select jsonb_agg(jsonb_build_object('table',x.name,'present',c.oid is not null,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
   'anon_read',case when c.oid is not null then has_any_column_privilege('anon',c.oid,'SELECT') end,
   'authenticated_read',case when c.oid is not null then has_any_column_privilege('authenticated',c.oid,'SELECT') end,
   'anon_mutate',case when c.oid is not null then has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('anon',c.oid,'INSERT,UPDATE') end,
   'authenticated_mutate',case when c.oid is not null then has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE') end) order by x.name)
 from (values('experience_public_ratings'),('experience_rating_display_settings')) x(name) left join pg_class c on c.oid=to_regclass('public.'||x.name)),
 'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'stable',p.provolatile='s',
   'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
   'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
 from (values('read_experience_rating_summaries','public.read_experience_rating_summaries(uuid[])'),('save_public_experience_rating','public.save_public_experience_rating(uuid,integer)')) x(name,signature)
 left join pg_proc p on p.oid=to_regprocedure(x.signature)),
 'own_contribution_read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='experience_public_ratings' and policyname='Members can read their own public rating contributions'),
 'completion_cascade_fk',(select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('public.experience_public_ratings') and confrelid='public.completions'::regclass and contype='f')
 )
union all
select 'Exact public rating and display fingerprints (unchanged across migration)',
 jsonb_build_object(
   'public_rating_count',(select count(*) from public.experience_public_ratings),
   'display_setting_count',(select count(*) from public.experience_rating_display_settings),
   'public_rating_rows',(select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.experience_public_ratings r),
   'display_setting_rows',(select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.experience_rating_display_settings r),
   'rpc_fingerprints',(select jsonb_agg(jsonb_build_object('name',p.proname,'fingerprint',md5(pg_get_functiondef(p.oid))) order by p.proname)
     from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('save_public_experience_rating','read_experience_rating_summaries'))
 )
union all
select 'Written review and moderation workflow metadata',
 jsonb_build_object(
 'tables',(select jsonb_agg(jsonb_build_object('table',x.name,'present',c.oid is not null,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
   'anon_read',case when c.oid is not null then has_any_column_privilege('anon',c.oid,'SELECT') end,
   'authenticated_read',case when c.oid is not null then has_any_column_privilege('authenticated',c.oid,'SELECT') end,
   'anon_mutate',case when c.oid is not null then has_any_column_privilege('anon',c.oid,'INSERT,UPDATE') or has_table_privilege('anon',c.oid,'DELETE,TRUNCATE') end,
   'authenticated_mutate',case when c.oid is not null then has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE') or has_table_privilege('authenticated',c.oid,'DELETE,TRUNCATE') end) order by x.name)
 from (values('experience_public_reviews'),('experience_review_reports'),('experience_review_moderation_holds'),('experience_review_moderation_audit')) x(name)
 left join pg_class c on c.oid=to_regclass('public.'||x.name)),
 'rpcs',(select jsonb_agg(jsonb_build_object('name',x.name,'present',p.oid is not null,'security_definer',p.prosecdef,'stable',p.provolatile='s',
   'anon_execute',case when p.oid is not null then has_function_privilege('anon',p.oid,'EXECUTE') end,
   'authenticated_execute',case when p.oid is not null then has_function_privilege('authenticated',p.oid,'EXECUTE') end) order by x.name)
 from (values('save_public_experience_review','public.save_public_experience_review(uuid,text)'),
   ('read_my_experience_review','public.read_my_experience_review(uuid)'),
   ('read_public_experience_reviews','public.read_public_experience_reviews(uuid,integer,timestamptz,uuid)'),
   ('report_experience_review','public.report_experience_review(uuid,text)'),
   ('read_experience_review_moderation_queue','public.read_experience_review_moderation_queue(integer,integer)'),
   ('moderate_experience_review','public.moderate_experience_review(uuid,timestamptz,text,text)')) x(name,signature)
 left join pg_proc p on p.oid=to_regprocedure(x.signature)),
 'review_rating_cascade_fk',(select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('public.experience_public_reviews') and confrelid='public.experience_public_ratings'::regclass and contype='f'),
 'report_review_cascade_fk',(select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('public.experience_review_reports') and confrelid=to_regclass('public.experience_public_reviews') and contype='f'),
 'hold_rating_fk_count',(select count(*) from pg_constraint where conrelid=to_regclass('public.experience_review_moderation_holds') and confrelid='public.experience_public_ratings'::regclass and contype='f')
 );
