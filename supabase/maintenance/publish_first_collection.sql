-- Scratch the City: publish the specifically approved first collection.
-- A founder-controlled editorial action, NOT a schema migration.
-- Requires the tested first-collection draft to exist and its exact contents
-- to remain unchanged. Run only after the disposable suite passes, the
-- application typechecks, and its draft remains hidden in the live UI.
-- Publication is availability, NOT verification. No experience, membership,
-- user history, admin privileges, or verification fields are written.

begin;

-- Brief editorial-table locks prevent list/canonical changes during review.
lock table public.catalogue_collections, public.catalogue_collection_activities in share row exclusive mode;
lock table public.cities, public.activities in share mode;

do $publish$
declare
  v_id constant uuid := 'a137cf05-f6f1-4ff7-864b-71b042a5bac9';
  v_expected record;
  v_activity_id uuid;
  v_link_count integer;
begin
  if not exists (
    select 1 from public.catalogue_collections
    where id=v_id and title='Five Iconic Landmarks'
      and publication_status='draft' and verification_status='unverified'
      and verified_at is null and verified_by is null
  ) then
    raise exception 'Expected the original unverified draft; no publication performed.';
  end if;

  if exists (
    select 1 from public.catalogue_collections
    where id<>v_id and lower(trim(title))=lower('Five Iconic Landmarks')
  ) then
    raise exception 'Another collection has the same title; no publication performed.';
  end if;

  if (select count(*) from public.catalogue_collection_activities
      where collection_id=v_id) <> 5 then
    raise exception 'Expected exactly five collection links; no publication performed.';
  end if;

  for v_expected in
    select * from (values
      (1, 'Barcelona', 'Spain', 'Admire the Sagrada Família'),
      (2, 'Paris', 'France', 'See the Eiffel Tower sparkle'),
      (3, 'Rome', 'Italy', 'Explore the Colosseum'),
      (4, 'Tokyo', 'Japan', 'Explore Senso-ji Temple'),
      (5, 'Sydney', 'Australia', 'Walk across the Sydney Harbour Bridge')
    ) as expected(position,city_name,country,activity_title)
    order by position
  loop
    begin
      select a.id into strict v_activity_id
      from public.activities a
      join public.cities c on c.id=a.city_id
      where a.title=v_expected.activity_title
        and c.name=v_expected.city_name and c.country=v_expected.country
        and a.publication_status='published';
    exception
      when no_data_found or too_many_rows then
        raise exception 'Expected exactly one published match for %; no publication performed.',
          v_expected.activity_title;
    end;

    select count(*) into v_link_count
    from public.catalogue_collection_activities
    where collection_id=v_id and activity_id=v_activity_id and position=v_expected.position;

    if v_link_count<>1 then
      raise exception 'Collection membership or order changed for %; no publication performed.',
        v_expected.activity_title;
    end if;
  end loop;

  update public.catalogue_collections
  set publication_status='published',updated_at=now()
  where id=v_id and publication_status='draft';
  if not found then
    raise exception 'Draft publication failed; no publication performed.';
  end if;
end;
$publish$;

commit;

-- Owner preview of the published, still unverified, existing five links.
select cc.id as collection_id,cc.title as collection_title,
       cc.publication_status,cc.verification_status,
       cca.position,c.name as city,c.country,a.title as experience
from public.catalogue_collections cc
join public.catalogue_collection_activities cca on cca.collection_id=cc.id
join public.activities a on a.id=cca.activity_id
join public.cities c on c.id=a.city_id
where cc.id='a137cf05-f6f1-4ff7-864b-71b042a5bac9'
order by cca.position;
