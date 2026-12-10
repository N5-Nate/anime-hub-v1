-- Do not create activity events when a routine sync only refreshes updated_at.
-- A real collection change is represented by a change to data or the row identity.
create or replace function public.anime_hub_log_collection_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
DECLARE
    v_user_id uuid;
    v_anime_id text;
    v_anime_title text;
    v_event_type text;
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.data IS NOT DISTINCT FROM OLD.data
       AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
       AND NEW.id IS NOT DISTINCT FROM OLD.id THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        v_user_id := OLD.user_id;
        v_anime_id := OLD.id;
        v_anime_title := COALESCE(OLD.data->>'title', OLD.id);
        v_event_type := 'anime_removed';
    ELSE
        v_user_id := NEW.user_id;
        v_anime_id := NEW.id;
        v_anime_title := COALESCE(NEW.data->>'title', NEW.id);

        IF TG_OP = 'INSERT' THEN
            v_event_type := 'anime_added';
        ELSE
            v_event_type := 'anime_updated';
        END IF;
    END IF;

    INSERT INTO public.anime_hub_activity (
        user_id,
        event_type,
        details
    )
    VALUES (
        v_user_id,
        v_event_type,
        jsonb_build_object(
            'anime_id', v_anime_id,
            'anime_title', v_anime_title
        )
    );

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$function$;
