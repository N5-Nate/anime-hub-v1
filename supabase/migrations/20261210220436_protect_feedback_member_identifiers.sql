-- Restrict member identifier columns and expose only safe member-specific state.
revoke select on public.anime_hub_feedback_posts from authenticated;
grant select (id,title,body,category,visibility,assigned_role,status,owner_decision_note,created_at,updated_at) on public.anime_hub_feedback_posts to authenticated;
revoke select on public.anime_hub_feedback_comments from authenticated;
grant select (id,post_id,body,is_internal,created_at) on public.anime_hub_feedback_comments to authenticated;
revoke select on public.anime_hub_feedback_votes from authenticated;
grant select (post_id) on public.anime_hub_feedback_votes to authenticated;
revoke delete on public.anime_hub_feedback_votes from authenticated;
drop policy if exists "Members remove own feedback vote" on public.anime_hub_feedback_votes;
revoke select on public.anime_hub_feedback_events from authenticated;
grant select (id,post_id,event_type,from_status,to_status,note,created_at) on public.anime_hub_feedback_events to authenticated;
create or replace function public.anime_hub_feedback_my_state()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_uid uuid := (select auth.uid());
begin
 if v_uid is null then raise exception 'Sign-in required'; end if;
 if not public.anime_hub_account_is_active() then raise exception 'Your account is not currently active'; end if;
 return jsonb_build_object(
  'my_post_ids',coalesce((select jsonb_agg(p.id) from public.anime_hub_feedback_posts p where p.author_id=v_uid),'[]'::jsonb),
  'my_vote_post_ids',coalesce((select jsonb_agg(v.post_id) from public.anime_hub_feedback_votes v where v.user_id=v_uid),'[]'::jsonb)
 );
end;
$$;
create or replace function public.anime_hub_feedback_remove_vote(p_post_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if (select auth.uid()) is null then raise exception 'Sign-in required'; end if;
 if not public.anime_hub_account_is_active() then raise exception 'Your account is not currently active'; end if;
 delete from public.anime_hub_feedback_votes where post_id=p_post_id and user_id=(select auth.uid());
end;
$$;
revoke all on function public.anime_hub_feedback_my_state() from public,anon;
revoke all on function public.anime_hub_feedback_remove_vote(uuid) from public,anon;
grant execute on function public.anime_hub_feedback_my_state() to authenticated;
grant execute on function public.anime_hub_feedback_remove_vote(uuid) to authenticated;
