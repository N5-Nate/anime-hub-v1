-- Public staff identity labels for public MUGENATE profiles.
-- Exposes only the role label for staff accounts whose profile is already public.
create or replace function public.get_public_anime_staff_role(p_username text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case ur.role
    when 'owner' then 'owner'
    when 'admin' then 'admin'
    when 'developer' then 'developer'
    when 'moderator' then 'moderator'
    else null
  end
  from public.profiles p
  left join public.user_roles ur on ur.user_id = p.id
  where lower(p.username) = lower(trim(p_username))
    and p.is_public = true
  limit 1;
$$;

revoke all on function public.get_public_anime_staff_role(text) from public;
grant execute on function public.get_public_anime_staff_role(text) to anon, authenticated;
