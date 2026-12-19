-- Expose feedback submitter usernames only to staff who can review each post.
create or replace function public.anime_hub_feedback_author_details(p_post_ids uuid[])
returns table(post_id uuid, username text)
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign-in required';
  end if;
  if not public.anime_hub_account_is_active() then
    raise exception 'Your account is not currently active';
  end if;

  return query
    select p.id,
           coalesce(nullif(pr.username,''), nullif(pr.display_name,''))::text
    from public.anime_hub_feedback_posts p
    left join public.profiles pr on pr.id=p.author_id
    where p.id = any(coalesce(p_post_ids, array[]::uuid[]))
      and private.anime_hub_feedback_can_manage_post(p.id);
end;
$$;

revoke all on function public.anime_hub_feedback_author_details(uuid[]) from public, anon;
grant execute on function public.anime_hub_feedback_author_details(uuid[]) to authenticated;
