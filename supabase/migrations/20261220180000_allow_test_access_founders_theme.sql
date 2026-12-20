create or replace function public.guard_founding_member_theme()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.theme_key = 'founders'
     and not exists (
       select 1
       from public.mugenate_founding_members fm
       where fm.user_id = new.id
     )
     and not exists (
       select 1
       from public.mugenate_founding_member_test_access ta
       where ta.user_id = new.id
     ) then
    raise exception 'The Founders theme is exclusive to MUGENATE Founding Members.';
  end if;

  return new;
end;
$function$;
