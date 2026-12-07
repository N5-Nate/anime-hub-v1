# Anime Hub

Your anime, your universe. A responsive, installable web-app starter.

## Current features
- Responsive desktop and mobile layout
- Add, edit and delete anime
- Watching, watchlist, completed, on-hold, dropped and interested statuses
- Full 34-title personal collection seeded without overwriting existing saved titles
- Season-by-season progress editor (one season per line)
- Automatic poster artwork and episode metadata lookup via AniList
- Episode progress buttons
- Priority tiers and favourites
- Search and status filtering
- Local browser storage with migration that appends missing collection entries
- JSON import/export for backup and moving your collection
- PWA manifest and service worker for install/offline shell

## Important current limitation
Anime data is still stored locally in each browser. Artwork lookup uses the public AniList GraphQL API. Cross-device cloud sync is not yet enabled; it requires a Supabase project URL and publishable/anon key plus database schema and authentication configuration. The app must not expose a Supabase service-role key.

## Run locally
You can open `index.html` directly for basic use. For install/PWA features, serve the folder over HTTPS or localhost. For example, with Python installed:

```bash
python -m http.server 8000
```

Then open http://localhost:8000.

## Free deployment path
A static host such as GitHub Pages can host this front end at no charge under its free offering. A later cloud-enabled release can use a free-tier database/auth provider such as Supabase. Free-tier limits and terms can change; verify them before relying on a provider for a public launch.

## Next development milestone
Connect Supabase for:
- owner authentication
- cloud database and poster storage
- public read-only collection view
- owner-only editing enforced by database row-level security
- optional friend accounts and individual collections later

Never put a Supabase service-role key in browser code. Only use the public anon/publishable key with correctly configured row-level security.
