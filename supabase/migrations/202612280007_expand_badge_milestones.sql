-- Expand Scratch the City achievement milestones.
-- Existing users receive any newly earned milestones immediately.
insert into public.badge_catalog (badge_key, name, description, icon, threshold)
values
  ('world_wanderer', 'World Wanderer', 'Complete 25 experiences.', '🧳', 25),
  ('adventure_collector', 'Adventure Collector', 'Complete 50 experiences.', '🏆', 50),
  ('legendary_explorer', 'Legendary Explorer', 'Complete 100 experiences.', '✨', 100)
on conflict (badge_key) do update set
  name = excluded.name,
  description = excluded.description,
  icon = excluded.icon,
  threshold = excluded.threshold;

insert into public.user_badges (user_id, badge_key)
select c.user_id, b.badge_key
from public.completions c
join public.badge_catalog b on (
  select count(*)
  from public.completions c2
  where c2.user_id = c.user_id
) >= b.threshold
where b.threshold in (25, 50, 100)
group by c.user_id, b.badge_key
on conflict (user_id, badge_key) do nothing;
