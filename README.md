# Anime Hub

**Your anime, your universe.** Anime Hub is a responsive, installable anime collection and discovery app, built as a static web front end with Supabase for accounts and cloud data.

## What it does

- Discover and search anime, with catalogue filters such as genre, studio, year and sort order.
- Keep a personal collection with statuses, favourites, priority and episode progress.
- Browse anime details, artwork, synopsis, ratings, trailers and episode information where catalogue data is available.
- Track individual episodes across seasons, including supported specials and films.
- Explore franchise connections with **Recommended**, **Chronological** and **Release order** viewing guides.
- Sign in for a cloud-synchronised collection, or use the available guest/local experience.
- Manage a profile, profile appearance and privacy settings, and share a public read-only profile when enabled.
- Use the responsive mobile and desktop layouts, with installable PWA support.

Catalogue and media coverage depends on the data returned by the connected providers; an unavailable trailer or relationship is shown as unavailable rather than treated as confirmed information.

## Technology

- Static HTML, CSS and JavaScript front end.
- Supabase Auth, Postgres, Row Level Security and Edge Functions for account and cloud features.
- TMDB catalogue/media integration through the Supabase `tmdb-search` Edge Function.
- AniList is the primary franchise relationship source, with optional Jikan (MyAnimeList) and Kitsu relationship enrichment.
- GitHub Pages deployment with a service worker for the installable app shell.

The browser uses a **publishable** Supabase key. Never place a Supabase service-role key or other server secret in front-end code. Access to user data must remain protected by database policies and server-side checks.

## Run locally

Serve the repository over localhost (rather than opening the HTML file directly) so browser modules, service-worker and PWA behaviour work as expected.

With Python installed:

```bash
python -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).

The hosted app uses the configured Supabase project and its deployed Edge Functions. Local development that exercises cloud features therefore also depends on those services being available.

## Deployment

The production front end is hosted with GitHub Pages. Changes pushed to the deployment branch are published by the repository's GitHub Actions workflow.

Bump the cache version in `sw.js` on every release that changes application assets. The installed app checks for a new service worker when it opens; the new worker takes control and reloads the page so the latest HTML, CSS and JavaScript are used. When checking a deployment, reopen the installed app while online and allow the update to finish.

## Beta testing

Anime Hub is being prepared for a small, invited friends beta. Before widening access, validate the real user journeys on both mobile and desktop:

1. Browse Discover as a guest without signing in; add anime and confirm the guest collection survives refresh on the same device.
2. Create an account, confirm the email link returns to the project site, then sign in and sign out.
3. Add anime, update status and episode progress, refresh, and confirm the cloud collection remains correct.
4. Test guest-to-account collection transfer, including duplicate titles, without losing progress.
5. Check franchise and episode guides against titles with different season, film and special structures.
6. Confirm public profiles respect the owner's privacy settings.
7. Check that catalogue or media-provider failures produce clear fallback messages and do not break the rest of the detail view.
8. Test on both mobile and desktop, including a fresh browser session.

Use a designated test account for test scenarios. Do not use destructive tests against a real collection.

## Project principles

- Preserve existing collection data and user progress.
- Prefer verified catalogue relationships over guessed viewing orders.
- Keep the experience usable when optional catalogue or media data is missing.
- Make the existing experience seamless before adding more features.
