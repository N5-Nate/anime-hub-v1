-- Audit trail hardening: internal notes do not reveal their content in the public timeline.
create or replace function public.anime_hub_feedback_update_status(p_post_id uuid,p_status text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_role text; v_old_status text; v_assigned_role text; v_is_owner boolean;
begin
 if (select auth.uid()) is null then raise exception 'Sign-in required'; end if;
 if p_status not in ('under_review','needs_information','awaiting_owner','approved','in_development','completed','declined','deferred') then raise exception 'Invalid feedback status'; end if;
 select ur.role into v_role from public.user_roles ur where ur.user_id=(select auth.uid());
 v_is_owner:=coalesce(v_role='owner',false);
 select p.status,p.assigned_role into v_old_status,v_assigned_role from public.anime_hub_feedback_posts p where p.id=p_post_id for update;
 if not found then raise exception 'Feedback item not found'; end if;
 if not v_is_owner and v_role is distinct from v_assigned_role then raise exception 'You are not authorised to manage this feedback item'; end if;
 if not v_is_owner and p_status not in ('under_review','needs_information','awaiting_owner') then raise exception 'Only the Owner can make final decisions'; end if;
 update public.anime_hub_feedback_posts set status=p_status,updated_at=now(),
  owner_decision_by=case when v_is_owner then (select auth.uid()) else owner_decision_by end,
  owner_decision_at=case when v_is_owner then now() else owner_decision_at end,
  owner_decision_note=case when v_is_owner then nullif(left(coalesce(p_note,''),1000),'') else owner_decision_note end
 where id=p_post_id;
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,from_status,to_status,note)
 values(p_post_id,(select auth.uid()),'status_changed',v_old_status,p_status,case when v_is_owner then nullif(left(coalesce(p_note,''),1000),'') else null end);
end;
$$;
create or replace function public.anime_hub_feedback_log_comment()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,note)
 values(new.post_id,new.author_id,'commented',case when new.is_internal then null else 'A comment was added' end);
 return new;
end;
$$;
create trigger anime_hub_feedback_log_comment after insert on public.anime_hub_feedback_comments for each row execute function public.anime_hub_feedback_log_comment();
revoke all on sequence public.anime_hub_feedback_events_id_seq from authenticated;
