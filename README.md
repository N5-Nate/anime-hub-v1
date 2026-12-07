# Anime Hub

Your anime, your universe. A responsive, installable web-app starter.

## What works in this first build
- Responsive desktop and mobile layout
- Add, edit and delete anime
- Watching, watchlist, completed, on-hold and dropped statuses
- Episode progress buttons
- Priority tiers and favourites
- Search and status filtering
- Local browser storage
- JSON import/export for backup and moving your collection
- PWA manifest and service worker for install/offline shell

## Important current limitation
This first build stores data in the browser on the device where you use it. It is a working personal prototype, not yet a cloud-synchronised shared collection. The Share button currently exports a backup and clearly indicates that cloud sharing is not connected. Do not expect changes to sync between phone and desktop yet.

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
