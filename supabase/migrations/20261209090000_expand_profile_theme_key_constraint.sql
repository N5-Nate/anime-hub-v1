alter table public.profiles drop constraint if exists profiles_theme_key_check;

alter table public.profiles
  add constraint profiles_theme_key_check
  check (theme_key = any (array[
    'midnight',
    'sakura',
    'ocean',
    'ember',
    'emerald',
    'crimson',
    'amethyst',
    'arctic',
    'custom'
  ]::text[]));
