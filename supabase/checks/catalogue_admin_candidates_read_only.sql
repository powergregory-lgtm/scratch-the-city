-- Read-only: use the project owner's SQL Editor to identify the intended
-- first global administrator. Do not share account identifiers unnecessarily.
select p.id as account_id,p.username,p.display_name,
       exists(select 1 from public.catalogue_admins ca where ca.user_id=p.id) as is_catalogue_admin
from public.profiles p
join auth.users u on u.id=p.id
order by p.username nulls last,p.id;
