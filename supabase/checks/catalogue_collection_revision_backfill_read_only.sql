-- Read-only immediately AFTER revision foundation migration; no personal IDs.
select 'Exact collection revision backfill' as section,jsonb_build_object(
 'expected_baseline_revisions',(select count(*) from public.catalogue_collections where publication_status in ('published','archived')),
 'actual_baseline_revisions',(select count(*) from public.catalogue_collection_revisions where revision_number=1 and source='baseline'),
 'other_revisions',(select count(*) from public.catalogue_collection_revisions where revision_number<>1 or source<>'baseline'),
 'baseline_mismatches',(select count(*) from public.catalogue_collections c left join public.catalogue_collection_revisions r on r.collection_id=c.id and r.revision_number=1
   where (c.publication_status='draft' and r.collection_id is not null)
     or (c.publication_status in ('published','archived') and (r.collection_id is null or r.activity_ids is distinct from
       coalesce((select array_agg(l.activity_id order by l.position,l.activity_id) from public.catalogue_collection_activities l where l.collection_id=c.id),array[]::uuid[])))),
 'expected_legacy_achievements',(select count(*) from public.user_saved_collections where completed_at is not null),
 'actual_legacy_achievements',(select count(*) from public.user_collection_revision_achievements where evidence_status='legacy_count_only'),
 'recorded_achievements',(select count(*) from public.user_collection_revision_achievements where evidence_status='recorded'),
 'legacy_achievement_mismatches',(select count(*) from public.user_saved_collections s left join public.user_collection_revision_achievements a on a.collection_id=s.collection_id and a.user_id=s.user_id and a.revision_number=1
   where s.completed_at is not null and (a.user_id is null or a.completed_at is distinct from s.completed_at
     or a.completed_item_count is distinct from s.completed_item_count or a.completed_activity_ids is not null or a.evidence_status<>'legacy_count_only'))
 ) as findings;
