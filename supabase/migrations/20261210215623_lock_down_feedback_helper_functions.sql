-- Move feedback RLS helpers out of the exposed public API schema and
-- revoke direct execution of trigger entry points.
create schema if not exists private;
revoke all on schema private from public,anon;
grant usage on schema private to authenticated;
alter function public.anime_hub_feedback_is_owner() set schema private;
alter function public.anime_hub_feedback_can_access_post(uuid) set schema private;
alter function public.anime_hub_feedback_can_manage_post(uuid) set schema private;
revoke all on function private.anime_hub_feedback_is_owner() from public,anon;
revoke all on function private.anime_hub_feedback_can_access_post(uuid) from public,anon;
revoke all on function private.anime_hub_feedback_can_manage_post(uuid) from public,anon;
grant execute on function private.anime_hub_feedback_is_owner() to authenticated;
grant execute on function private.anime_hub_feedback_can_access_post(uuid) to authenticated;
grant execute on function private.anime_hub_feedback_can_manage_post(uuid) to authenticated;
revoke all on function public.anime_hub_feedback_prepare_post() from public,anon,authenticated;
revoke all on function public.anime_hub_feedback_log_submission() from public,anon,authenticated;
revoke all on function public.anime_hub_feedback_log_comment() from public,anon,authenticated;
create or replace function public.anime_hub_feedback_route_post(p_post_id uuid,p_role text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if not private.anime_hub_feedback_is_owner() then raise exception 'Only the Owner can change feedback routing'; end if;
 if p_role not in ('admin','developer','moderator') then raise exception 'Invalid staff role'; end if;
 update public.anime_hub_feedback_posts set assigned_role=p_role,updated_at=now() where id=p_post_id;
 if not found then raise exception 'Feedback item not found'; end if;
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,note)
 values(p_post_id,(select auth.uid()),'routed',left('Routed to '||p_role||case when nullif(p_note,'') is null then '' else ': '||p_note end,1000));
end;
$$;
revoke all on function public.anime_hub_feedback_route_post(uuid,text,text) from public,anon;
grant execute on function public.anime_hub_feedback_route_post(uuid,text,text) to authenticated;
create index if not exists feedback_comments_author_idx on public.anime_hub_feedback_comments(author_id);
create index if not exists feedback_events_actor_idx on public.anime_hub_feedback_events(actor_id);
create index if not exists feedback_posts_owner_decision_idx on public.anime_hub_feedback_posts(owner_decision_by);
