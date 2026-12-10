-- Ensure suspended accounts cannot read, vote on or manage feedback.
create or replace function private.anime_hub_feedback_can_access_post(p_post_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select public.anime_hub_account_is_active() and exists(
  select 1 from public.anime_hub_feedback_posts p
  left join public.user_roles ur on ur.user_id=(select auth.uid())
  where p.id=p_post_id and (p.visibility='public' or p.author_id=(select auth.uid()) or ur.role='owner' or ur.role=p.assigned_role)
 );
$$;
create or replace function private.anime_hub_feedback_can_manage_post(p_post_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select public.anime_hub_account_is_active() and exists(
  select 1 from public.anime_hub_feedback_posts p
  left join public.user_roles ur on ur.user_id=(select auth.uid())
  where p.id=p_post_id and (ur.role='owner' or ur.role=p.assigned_role)
 );
$$;
-- The status and routing RPCs also verify account status before acting.
-- Recreate these function definitions in the migration so the database's
-- authoritative permission checks remain versioned with the application.
create or replace function public.anime_hub_feedback_update_status(p_post_id uuid,p_status text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_role text; v_old_status text; v_assigned_role text; v_is_owner boolean; v_final boolean;
begin
 if (select auth.uid()) is null then raise exception 'Sign-in required'; end if;
 if not public.anime_hub_account_is_active() then raise exception 'Your account is not currently active'; end if;
 if p_status not in ('under_review','needs_information','awaiting_owner','approved','in_development','completed','declined','deferred') then raise exception 'Invalid feedback status'; end if;
 select ur.role into v_role from public.user_roles ur where ur.user_id=(select auth.uid());
 v_is_owner:=coalesce(v_role='owner',false); v_final:=p_status in ('approved','in_development','completed','declined','deferred');
 select p.status,p.assigned_role into v_old_status,v_assigned_role from public.anime_hub_feedback_posts p where p.id=p_post_id for update;
 if not found then raise exception 'Feedback item not found'; end if;
 if not v_is_owner and v_role is distinct from v_assigned_role then raise exception 'You are not authorised to manage this feedback item'; end if;
 if not v_is_owner and p_status not in ('under_review','needs_information','awaiting_owner') then raise exception 'Only the Owner can make final decisions'; end if;
 update public.anime_hub_feedback_posts set status=p_status,updated_at=now(),
  owner_decision_by=case when v_is_owner and v_final then (select auth.uid()) else owner_decision_by end,
  owner_decision_at=case when v_is_owner and v_final then now() else owner_decision_at end,
  owner_decision_note=case when v_is_owner and v_final then nullif(left(coalesce(p_note,''),1000),'') else owner_decision_note end
 where id=p_post_id;
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,from_status,to_status,note)
 values(p_post_id,(select auth.uid()),'status_changed',v_old_status,p_status,case when v_is_owner and v_final then nullif(left(coalesce(p_note,''),1000),'') else null end);
end;
$$;
create or replace function public.anime_hub_feedback_route_post(p_post_id uuid,p_role text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if (select auth.uid()) is null then raise exception 'Sign-in required'; end if;
 if not public.anime_hub_account_is_active() then raise exception 'Your account is not currently active'; end if;
 if not private.anime_hub_feedback_is_owner() then raise exception 'Only the Owner can change feedback routing'; end if;
 if p_role not in ('admin','developer','moderator') then raise exception 'Invalid staff role'; end if;
 update public.anime_hub_feedback_posts set assigned_role=p_role,updated_at=now() where id=p_post_id;
 if not found then raise exception 'Feedback item not found'; end if;
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,note)
 values(p_post_id,(select auth.uid()),'routed',left('Routed to '||p_role||case when nullif(p_note,'') is null then '' else ': '||p_note end,1000));
end;
$$;
drop policy if exists "Members remove own feedback vote" on public.anime_hub_feedback_votes;
create policy "Members remove own feedback vote" on public.anime_hub_feedback_votes for delete to authenticated using(user_id=(select auth.uid()) and public.anime_hub_account_is_active());
drop policy if exists "Members vote on public feedback" on public.anime_hub_feedback_votes;
create policy "Members vote on public feedback" on public.anime_hub_feedback_votes for insert to authenticated with check(user_id=(select auth.uid()) and public.anime_hub_account_is_active() and private.anime_hub_feedback_can_access_post(post_id) and exists(select 1 from public.anime_hub_feedback_posts p where p.id=post_id and p.visibility='public'));
