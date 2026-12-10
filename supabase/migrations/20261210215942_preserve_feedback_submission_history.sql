-- Keep member submissions and their audit history intact after creation.
drop policy if exists "Authors delete new feedback" on public.anime_hub_feedback_posts;
revoke delete on public.anime_hub_feedback_posts from authenticated;
