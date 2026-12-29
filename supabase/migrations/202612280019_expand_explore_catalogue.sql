-- Expand the public Explore catalogue with more destinations and experiences.
-- Safe to run more than once. Execute in the Supabase SQL Editor.

insert into public.cities (name, country, country_code, slug, description)
values
  ('Rome', 'Italy', 'IT', 'rome', 'Ancient history, lively piazzas, neighbourhood trattorias and unforgettable architecture.'),
  ('London', 'United Kingdom', 'GB', 'london', 'World-class museums, iconic streets, green spaces and an ever-changing food scene.'),
  ('Barcelona', 'Spain', 'ES', 'barcelona', 'Mediterranean beaches, bold architecture, tapas bars and lively neighbourhoods.'),
  ('Vancouver', 'Canada', 'CA', 'vancouver', 'Ocean views, mountain trails, diverse food and an outdoors-first city lifestyle.'),
  ('Cape Town', 'South Africa', 'ZA', 'cape-town', 'Dramatic coastlines, mountain adventures, creative neighbourhoods and rich local culture.'),
  ('Sydney', 'Australia', 'AU', 'sydney', 'Harbour views, famous beaches, coastal walks and a relaxed outdoor culture.'),
  ('Marrakech', 'Morocco', 'MA', 'marrakech', 'Colourful souks, historic palaces, gardens and the flavours of Moroccan cuisine.'),
  ('Rio de Janeiro', 'Brazil', 'BR', 'rio-de-janeiro', 'Golden beaches, mountain viewpoints, music and vibrant city neighbourhoods.')
on conflict (slug) do update set
  name = excluded.name,
  country = excluded.country,
  country_code = excluded.country_code,
  description = excluded.description;

insert into public.activities (city_id, title, description, category, estimated_minutes)
select c.id, v.title, v.description, v.category, v.estimated_minutes
from (values
  ('rome', 'Explore the Colosseum', 'Discover the scale and stories of one of ancient Rome’s most remarkable landmarks.', 'Culture', 120),
  ('rome', 'Make a wish at Trevi Fountain', 'Visit the famous fountain and wander the surrounding historic streets.', 'Iconic View', 45),
  ('rome', 'Taste your way through Trastevere', 'Spend an evening exploring lively lanes, local trattorias and classic Roman dishes.', 'Food & Drink', 120),
  ('rome', 'Walk through the Roman Forum', 'Explore the ruins and viewpoints at the heart of ancient Roman public life.', 'Culture', 90),

  ('london', 'Visit the British Museum', 'Explore collections and stories spanning cultures and centuries.', 'Culture', 120),
  ('london', 'Walk along the South Bank', 'Follow the Thames past riverside landmarks, markets and street performers.', 'Neighbourhood', 90),
  ('london', 'Explore Borough Market', 'Sample food from independent traders in one of the city’s best-known markets.', 'Food & Drink', 75),
  ('london', 'See the view from Primrose Hill', 'Climb to a much-loved viewpoint for a broad panorama across London.', 'Outdoors', 60),

  ('barcelona', 'Admire the Sagrada Família', 'Take in the intricate architecture of Gaudí’s extraordinary basilica.', 'Culture', 120),
  ('barcelona', 'Wander through the Gothic Quarter', 'Get lost among historic lanes, small squares and hidden corners.', 'Neighbourhood', 90),
  ('barcelona', 'Enjoy tapas in El Born', 'Discover lively bars and share a selection of local tapas dishes.', 'Food & Drink', 90),
  ('barcelona', 'Relax at Barceloneta Beach', 'Spend time beside the Mediterranean on Barcelona’s popular city beach.', 'Outdoors', 120),

  ('vancouver', 'Walk the Stanley Park Seawall', 'Follow the waterfront path for forest, harbour and mountain views.', 'Outdoors', 120),
  ('vancouver', 'Visit Granville Island Public Market', 'Browse local produce, artisan stalls and tempting food counters.', 'Food & Drink', 90),
  ('vancouver', 'Ride the Grouse Mountain Skyride', 'Take in sweeping views over the city and surrounding mountains.', 'Adventure', 150),
  ('vancouver', 'Explore Gastown', 'Discover historic streets, independent shops and cafés in a distinctive neighbourhood.', 'Neighbourhood', 75),

  ('cape-town', 'Take in the views from Table Mountain', 'Reach one of Cape Town’s most famous viewpoints and enjoy its dramatic scenery.', 'Outdoors', 180),
  ('cape-town', 'Explore the V&A Waterfront', 'Browse the waterfront, discover local makers and enjoy the harbour atmosphere.', 'Neighbourhood', 120),
  ('cape-town', 'Visit Kirstenbosch Botanical Garden', 'Wander through beautiful gardens set against the slopes of Table Mountain.', 'Outdoors', 120),
  ('cape-town', 'Discover Bo-Kaap', 'Explore a colourful historic neighbourhood and learn about its Cape Malay heritage.', 'Culture', 90),

  ('sydney', 'Walk across the Sydney Harbour Bridge', 'Experience one of the world’s best-known harbour views on foot.', 'Adventure', 90),
  ('sydney', 'Spend a day at Bondi Beach', 'Enjoy the sand, surf and lively coastal atmosphere at Bondi.', 'Outdoors', 150),
  ('sydney', 'Explore the Royal Botanic Garden', 'Take a peaceful walk through gardens beside the harbour and city skyline.', 'Outdoors', 90),
  ('sydney', 'Discover the Rocks', 'Explore historic laneways, markets and waterfront views near the harbour.', 'Neighbourhood', 90),

  ('marrakech', 'Explore the Medina souks', 'Browse winding market lanes filled with crafts, textiles, spices and local finds.', 'Culture', 120),
  ('marrakech', 'Visit Bahia Palace', 'Discover detailed decoration, courtyards and gardens in this historic palace.', 'Culture', 90),
  ('marrakech', 'Enjoy a traditional Moroccan meal', 'Try a tagine and other local dishes in a welcoming neighbourhood restaurant.', 'Food & Drink', 90),
  ('marrakech', 'Find calm in Jardin Majorelle', 'Explore the vivid colours and carefully designed paths of this celebrated garden.', 'Outdoors', 90),

  ('rio-de-janeiro', 'See Rio from Sugarloaf Mountain', 'Take in sweeping views of the city, beaches and surrounding coastline.', 'Iconic View', 120),
  ('rio-de-janeiro', 'Spend time on Copacabana Beach', 'Enjoy the lively waterfront and long stretch of sand beside the city.', 'Outdoors', 120),
  ('rio-de-janeiro', 'Explore the Selarón Steps', 'Visit the colourful staircase known for its vibrant mosaic tiles.', 'Culture', 45),
  ('rio-de-janeiro', 'Discover Santa Teresa', 'Wander through an artistic hillside neighbourhood with cafés and galleries.', 'Neighbourhood', 120)
) as v(city_slug, title, description, category, estimated_minutes)
join public.cities c on c.slug = v.city_slug
where not exists (
  select 1 from public.activities a
  where a.city_id = c.id and a.title = v.title
);
