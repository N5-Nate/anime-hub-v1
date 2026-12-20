-- Public-facing staff role labels for MUGENATE profiles.
-- Exposes only the role label, never permissions or internal account metadata.
create or replace function public.get_public_anime_role_label(p_username text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case ur.role
    when 'owner' then 'owner'
    when 'admin' then 'admin'
    when 'developer' then 'developer'
    when 'moderator' then 'moderator'
    else null
  end
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id
  where lower(p.username) = lower(trim(p_username))
  limit 1;
$$;

revoke all on function public.get_public_anime_role_label(text) from public;
grant execute on function public.get_public_anime_role_label(text) to anon, authenticated;
