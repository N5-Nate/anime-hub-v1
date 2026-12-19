# MUGENATE backup and disaster recovery

This workflow creates an encrypted daily logical backup of the MUGENATE Supabase project and stores it in a private Google Drive folder. It is deliberately separate from the public GitHub Pages application.

## What is backed up

- PostgreSQL roles, application schema and application data for `public` and `private`.
- Supabase Auth account rows from `auth.users` and linked identities from `auth.identities` (including password hashes).
- The live `supabase_migrations.schema_migrations` ledger, alongside the checked-in migration SQL files.
- Custom RLS policies and non-internal triggers attached to Supabase-managed `auth` and `storage` tables, exported as reviewable JSON so project-specific hooks and avatar policies can be recreated.
- Supabase Storage bucket settings, full `storage.buckets`/`storage.objects` metadata snapshots, object metadata and the actual object bytes for the configured buckets (currently `avatars`).
- The repository's Supabase migrations and Edge Function source.
- A timestamped manifest and SHA-256 checksums for Storage objects and the encrypted archive.

The backup does not export active login sessions, project API keys, Auth provider settings, SMTP settings, Edge Function secrets, project encryption root keys, or all Supabase dashboard settings. These must be reconfigured during a disaster recovery. Users should expect to sign in again after recovery. Keep a separate secure record of required project configuration; never put secrets in this repository.

## Required GitHub Actions secrets

Add these under **Repository → Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Purpose |
| --- | --- |
| `SUPABASE_DB_URL` | Supabase Session Pooler connection string, including database password and `sslmode=require`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side key used only by the Storage export helper. Never use this in browser code. |
| `AGE_RECIPIENT` | Public age encryption recipient (starts with `age1`). This is safe to use for encryption; keep the matching private identity offline and separate. |
| `RCLONE_CONFIG_B64` | Base64-encoded rclone configuration for the Google Drive OAuth connection named `mugenate-drive`. Treat it as a credential. |

Use the Session Pooler connection string from Supabase **Connect**. GitHub-hosted runners are IPv4-only by default, while Supabase direct database endpoints may resolve to IPv6. Do not put the database password, service-role key, Google OAuth token, rclone config or age private key in chat, source code, workflow logs or repository files.

### Prepare the age encryption key

On a trusted PC with age installed:

```sh
age-keygen -o mugenate-backup-age-key.txt
```

Keep `mugenate-backup-age-key.txt` offline in a secure location and make a second secure copy. The generated public recipient (the `age1...` value) goes in GitHub secret `AGE_RECIPIENT`. The private key is needed to decrypt backups and must never be uploaded to Drive or GitHub.

### Prepare Google Drive with rclone

1. Install rclone on the trusted PC and run `rclone config`.
2. Create a remote named exactly `mugenate-drive`, choose Google Drive, and complete Google's browser sign-in using the Gmail account selected for MUGENATE backups.
3. Use the least-privilege Drive scope offered by rclone that still allows the remote to create and manage its own backup folder. Do not share the backup folder publicly.
4. Confirm `rclone lsd mugenate-drive:` works.
5. Encode the resulting local rclone config file as one line:
   - macOS/Linux: `base64 -w 0 ~/.config/rclone/rclone.conf`
   - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:APPDATA\rclone\rclone.conf"))`
6. Store that output as GitHub secret `RCLONE_CONFIG_B64`. Do not send it in chat or commit the config file.

Google OAuth tokens are sensitive. If the Google OAuth consent screen is left in Testing mode, refresh tokens for external users may expire after seven days. Configure the OAuth consent screen appropriately for long-lived use and review Google's current verification requirements before relying on unattended backups.

## Configure the Supabase secrets

- In Supabase Dashboard → Project → Connect, copy the Session Pooler connection string and add it as `SUPABASE_DB_URL`. Include `sslmode=require`.
- In Supabase Dashboard → Project Settings → API, copy the server-side service-role key and add it as `SUPABASE_SERVICE_ROLE_KEY`. Do not use a publishable/anon key.
- The workflow is pinned to the MUGENATE project URL and currently backs up the `avatars` bucket. Update `SUPABASE_STORAGE_BUCKETS` in the workflow if more buckets are added.

## Run and monitor

After this workflow has been merged into `main` and all four secrets are present:

1. Open GitHub → Actions → **MUGENATE encrypted off-site backup**.
2. Select **Run workflow**.
3. Confirm the run completes and the encrypted archive appears in the private Drive folder `mugenate-backups`.
4. Confirm the workflow runs daily at 03:23 UTC. GitHub scheduled workflows run from the default branch and may be delayed during busy periods.
5. Enable GitHub Actions failure notifications for the repository owner. A failed job is not a successful backup.

The workflow retains encrypted archives for 30 days and deletes older matching backup archives from the Drive destination. Keep the age private key separately: losing it makes every encrypted archive unreadable.

## Recovery outline

Recovery is a controlled manual operation, not an automatic overwrite of production:

1. Create a new Supabase project in the same region and a compatible Postgres/Supabase version. Do not delete or overwrite the original project.
2. Download the chosen `.tar.gz.age` archive from Drive to a trusted PC.
3. Decrypt it with the offline age private key:
   `age --decrypt -i mugenate-backup-age-key.txt -o mugenate-backup.tar.gz mugenate-backup-YYYYMMDDTHHMMSSZ.tar.gz.age`
4. Extract it and inspect the manifest, checksums and migration ledger before restoring.
5. Restore roles and application schema/data using the Supabase CLI/psql procedure in the official Supabase Backup and Restore guide. Review generated SQL first; do not blindly apply managed Supabase platform objects. Reconcile the exported `database/migration-history.sql` with the checked-in migration files and the target project's migration ledger; do not insert history rows blindly or mark migrations applied unless their SQL has been verified as already represented.
6. Review `database/managed-schema-customizations.json`. Recreate the listed custom Auth/Storage policies and triggers against the new project's managed tables, after confirming each target table and referenced function exists. Do not blindly replay these definitions over platform-managed objects.
7. Restore Auth users and identities only into the compatible new project's Auth schema. Review for schema-version differences and test login with a designated test account before switching the application.
8. Recreate the Storage bucket and upload the backed-up object files through the Storage API or Dashboard, using `database/storage-database-metadata.json` and `storage/storage-manifest.json` as references for object paths, ownership and metadata. Do not directly insert rows into Supabase-managed Storage tables unless following a reviewed, version-compatible migration procedure. Do not make the backup folder public.
9. Re-deploy Edge Functions and restore their secrets from the separately held secure configuration record. Reconfigure Auth providers, redirect URLs, SMTP, API settings and any other project-level settings.
10. Verify account sign-in, collection rows, progress, public profile privacy, avatar rendering, roles/RLS and feedback data before changing the app's Supabase URL/keys.
11. Keep the old project intact until the replacement has passed acceptance tests.

A monthly restore exercise into a disposable project is required before treating the system as disaster-recovery ready.

## Important

- Backups contain personal data and authentication password hashes. Encryption is mandatory; restrict Google Drive access to the account owner.
- Do not upload plaintext dumps or backup archives as GitHub Actions artifacts.
- Do not commit backup files, database connection strings, service-role keys, OAuth tokens or encryption private keys.
- The first scheduled backup cannot run until this change is merged to the default branch and the required secrets have been configured.
