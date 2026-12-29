-- Scratch the City: starter city and activity catalogue.
-- Safe to run more than once. Execute in the Supabase SQL Editor.

insert into public.cities (name, country, country_code, slug, description)
values
  ('Paris', 'France', 'FR', 'paris', 'Discover iconic landmarks, neighbourhood cafés, art, and unforgettable views.'),
  ('Tokyo', 'Japan', 'JP', 'tokyo', 'Explore vibrant streets, hidden food spots, serene temples, and modern culture.'),
  ('New York', 'United States', 'US', 'new-york', 'Experience world-famous sights, local neighbourhoods, food, and culture.')
on conflict (slug) do update set
  name = excluded.name,
  country = excluded.country,
  country_code = excluded.country_code,
  description = excluded.description;

insert into public.activities (city_id, title, description, category, estimated_minutes)
select c.id, v.title, v.description, v.category, v.estimated_minutes
from (values
  ('paris', 'See the Eiffel Tower sparkle', 'Take in one of the city’s most iconic landmarks and enjoy the view from the surrounding gardens.', 'Iconic View', 90),
  ('paris', 'Wander through Montmartre', 'Explore winding streets, artists’ corners, and the atmosphere of this historic hilltop neighbourhood.', 'Neighbourhood', 120),
  ('paris', 'Enjoy a classic Parisian café', 'Slow down with a coffee and pastry at a neighbourhood café and watch the city go by.', 'Food & Drink', 60),
  ('tokyo', 'Find a hidden ramen spot', 'Seek out a local ramen shop and enjoy a comforting bowl of one of Tokyo’s signature dishes.', 'Food & Drink', 75),
  ('tokyo', 'Explore Senso-ji Temple', 'Visit a historic temple and stroll through the lively streets and market nearby.', 'Culture', 90),
  ('tokyo', 'Walk through Shibuya', 'Experience the energy of one of Tokyo’s best-known districts and its famous crossing.', 'Neighbourhood', 60),
  ('new-york', 'Visit Central Park', 'Take a break from the city streets with a walk through New York’s beloved urban park.', 'Outdoors', 90),
  ('new-york', 'See the city from the High Line', 'Walk this elevated park for a unique perspective on the city and its architecture.', 'Iconic View', 60),
  ('new-york', 'Explore a neighbourhood food market', 'Discover local flavours and grab a bite at a bustling food market.', 'Food & Drink', 75)
) as v(city_slug, title, description, category, estimated_minutes)
join public.cities c on c.slug = v.city_slug
where not exists (
  select 1
  from public.activities a
  where a.city_id = c.id and a.title = v.title
);
