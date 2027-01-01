-- Stage 030 postflight only (after migration). No identities or private data.
begin transaction read only;
select '05 Geographic and assignment baseline' as section,jsonb_build_object(
 'country_records',(select count(*) from public.catalogue_countries),
 'distinct_city_countries',(select count(distinct country) from public.cities),
 'unmapped_cities',(select count(*) from public.cities c where not exists(select 1 from public.catalogue_countries k where k.name=c.country)),
 'scope_records',(select count(*) from public.catalogue_admin_scopes),
 'active_scopes',(select count(*) from public.catalogue_admin_scopes where user_id is not null and revoked_at is null),
 'global_admin_count',(select count(*) from public.catalogue_admins)) as findings;
commit;
