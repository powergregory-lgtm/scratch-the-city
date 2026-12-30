-- Scratch the City: prepare the first curated collection as an unpublished draft.
-- One-time, founder-controlled editorial operation; NOT a schema migration.
-- Run only after the disposable catalogue regression passes and the founder
-- approves the five titles. Run in the main project's SQL Editor as the owner,
-- not in the application. This deliberately does NOT publish or verify anything,
-- change admin privileges, or insert/update any individual experience.

begin;

-- Prevent a concurrent editorial insert from racing the duplicate-title check.
-- These locks cover catalogue editorial tables only and last until commit.
lock table public.catalogue_collections in share row exclusive mode;
lock table public.cities, public.activities in share mode;

do $draft$
declare
  v_collection_id constant uuid := 'a137cf05-f6f1-4ff7-864b-71b042a5bac9';
  v_title constant text := 'Five Iconic Landmarks';
  v_item record;
  v_activity_id uuid;
  v_ids uuid[] := array[]::uuid[];
begin
  if exists (
    select 1 from public.catalogue_collections c
    where c.id = v_collection_id or lower(trim(c.title)) = lower(v_title)
  ) then
    raise exception 'The first collection already exists; no changes made.';
  end if;

  -- Match exact existing published canonical records, not guessed IDs.
  for v_item in
    select *
    from (values
      (1, 'Barcelona', 'Spain', 'Admire the Sagrada Família'),
      (2, 'Paris', 'France', 'See the Eiffel Tower sparkle'),
      (3, 'Rome', 'Italy', 'Explore the Colosseum'),
      (4, 'Tokyo', 'Japan', 'Explore Senso-ji Temple'),
      (5, 'Sydney', 'Australia', 'Walk across the Sydney Harbour Bridge')
    ) as expected(position, city_name, country, activity_title)
    order by position
  loop
    begin
      select a.id into strict v_activity_id
      from public.activities a
      join public.cities c on c.id = a.city_id
      where a.title = v_item.activity_title
        and c.name = v_item.city_name
        and c.country = v_item.country
        and a.publication_status = 'published';
    exception
      when no_data_found or too_many_rows then
        raise exception 'Expected exactly one published match for % in %, %; no changes made.',
          v_item.activity_title, v_item.city_name, v_item.country;
    end;

    if v_activity_id = any(v_ids) then
      raise exception 'A canonical activity matched more than once; no changes made.';
    end if;
    v_ids := array_append(v_ids, v_activity_id);
  end loop;

  if cardinality(v_ids) <> 5 then
    raise exception 'Expected five unique published activities; no changes made.';
  end if;

  insert into public.catalogue_collections
    (id, title, description, category, publication_status, verification_status)
  values
    (v_collection_id, v_title,
     'Discover five iconic landmarks across five remarkable cities.',
     'Landmarks', 'draft', 'unverified');

  insert into public.catalogue_collection_activities
    (collection_id, activity_id, position)
  select v_collection_id, item.activity_id, item.position::integer
  from unnest(v_ids) with ordinality as item(activity_id, position);

  if (select count(*) from public.catalogue_collection_activities
      where collection_id = v_collection_id) <> 5 then
    raise exception 'Collection link count is not five; no changes made.';
  end if;
end;
$draft$;

commit;

-- Owner-only preview. The draft remains invisible in public discovery.
select cc.id as collection_id, cc.title as collection_title,
       cc.publication_status, cc.verification_status,
       cca.position, c.name as city, c.country, a.title as experience
from public.catalogue_collections cc
join public.catalogue_collection_activities cca on cca.collection_id = cc.id
join public.activities a on a.id = cca.activity_id
join public.cities c on c.id = a.city_id
where cc.id = 'a137cf05-f6f1-4ff7-864b-71b042a5bac9'
order by cca.position;
