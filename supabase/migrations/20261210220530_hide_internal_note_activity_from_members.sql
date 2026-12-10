-- Do not expose the existence of staff-only notes in member-visible timelines.
create or replace function public.anime_hub_feedback_log_comment()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if not new.is_internal then
  insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,note)
  values(new.post_id,new.author_id,'commented','A comment was added');
 end if;
 return new;
end;
$$;
