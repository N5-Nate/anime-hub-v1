alter table public.profiles
  add column if not exists theme_settings jsonb not null default '{}'::jsonb;

create or replace function public.get_public_anime_profile(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  profile_row public.profiles%rowtype;
  public_collection jsonb := '[]'::jsonb;
  featured_collection jsonb := '[]'::jsonb;
begin
  select *
    into profile_row
    from public.profiles
   where lower(username) = lower(trim(p_username))
     and is_public = true
   limit 1;

  if not found then
    return null;
  end if;

  if profile_row.collection_public then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', id, 'title', data->'title', 'status', data->'status',
          'priority', data->'priority', 'episode', data->'episode',
          'total', data->'total', 'seasons', data->'seasons',
          'currentSeason', data->'currentSeason', 'poster', data->'poster',
          'favourite', data->'favourite', 'episodeGuide', data->'episodeGuide',
          'watchedEpisodes', data->'watchedEpisodes', 'rating', data->'rating',
          'personalRating', data->'personalRating', 'review', data->'review',
          'genres', data->'genres', 'catalogue', data->'catalogue'
        )
        order by coalesce(data->>'title', '')
      ), '[]'::jsonb
    )
    into public_collection
    from public.anime_entries
    where user_id = profile_row.id;
  end if;

  if cardinality(profile_row.featured_anime) > 0 then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', id, 'title', data->'title', 'status', data->'status',
          'priority', data->'priority', 'episode', data->'episode',
          'total', data->'total', 'seasons', data->'seasons',
          'currentSeason', data->'currentSeason', 'poster', data->'poster',
          'favourite', data->'favourite', 'episodeGuide', data->'episodeGuide',
          'watchedEpisodes', data->'watchedEpisodes', 'rating', data->'rating',
          'personalRating', data->'personalRating', 'review', data->'review',
          'genres', data->'genres', 'catalogue', data->'catalogue'
        )
        order by array_position(profile_row.featured_anime, id)
      ), '[]'::jsonb
    )
    into featured_collection
    from public.anime_entries
    where user_id = profile_row.id
      and id = any(profile_row.featured_anime);
  end if;

  return jsonb_build_object(
    'username', profile_row.username,
    'display_name', profile_row.display_name,
    'bio', profile_row.bio,
    'avatar_url', profile_row.avatar_url,
    'banner_url', profile_row.banner_url,
    'banner_position_x', profile_row.banner_position_x,
    'banner_position_y', profile_row.banner_position_y,
    'banner_zoom', profile_row.banner_zoom,
    'theme_key', profile_row.theme_key,
    'theme_settings', coalesce(profile_row.theme_settings, '{}'::jsonb),
    'featured_anime', featured_collection,
    'collection_sections', to_jsonb(profile_row.collection_sections),
    'created_at', profile_row.created_at,
    'collection_public', profile_row.collection_public,
    'anime', public_collection
  );
end;
$function$;
