# MUGENATE migration-history reconciliation

Last reviewed: 2026-12-11  
Environment: connected Supabase project and development branch `rebrand/mugenate-theme-system`.

## Inventory result

- Live `supabase_migrations.schema_migrations`: **31 rows**.
- Checked-in `supabase/migrations`: **22 SQL files**.
- Exact version-prefix matches: **18**.
- Live ledger rows without an exact-version SQL file: **13**.
- Repository SQL files without an exact-version ledger row: **4**.

This is a filename/version comparison, not proof that the live schema is missing objects or that a migration was not applied. Some differences may reflect manual application, timestamp changes or migrations that were later consolidated.

## Live ledger rows without an exact-version file

| Live version | Live ledger name | Finding |
| --- | --- | --- |
| `20261207234031` | `add_personal_profile_themes` | No same-name file found |
| `20261207235834` | `add_profile_banner_support` | No same-name file found |
| `20261208001406` | `add_profile_featured_anime` | No same-name file found |
| `20261208001548` | `add_profile_collection_sections` | No same-name file found |
| `20261208001954` | `add_profile_banner_crop_controls` | No same-name file found |
| `20261208080346` | `202612080001_first_time_discovery_onboarding` | Same-name migration exists with a different version prefix |
| `20261208101243` | `add_public_catalogue_rate_limit` | No same-name file found |
| `20261208132238` | `add_personal_anime_ratings_and_reviews` | No same-name file found |
| `20261209085018` | `expand_profile_theme_key_constraint` | Same-name migration exists with a different version prefix |
| `20261209151716` | `add_responsive_profile_banner_positions` | No same-name file found |
| `20261209231545` | `optimize_rls_initplan_policies` | No same-name file found |
| `20261210143402` | `create_private_anime_archive` | No same-name file found |
| `20261211095648` | `harden_profile_function_search_paths` | No same-name file found |

## Repository files without an exact-version ledger row

- `202612070001_profiles.sql`
- `202612070002_profile_avatars_and_username_check.sql`
- `202612080001_first_time_discovery_onboarding.sql` — same-name live ledger entry exists under version `20261208080346`.
- `20261209090000_expand_profile_theme_key_constraint.sql` — same-name live ledger entry exists under version `20261209085018`.

## Safe handling decision

The current schema is the source of truth for the live application. The original SQL for the 11 absent historical migration names was not recoverable from the repository's commit history. Reconstructing historical SQL from current tables/functions would be guesswork and could produce unsafe or non-idempotent migrations.

Therefore:

1. **Do not** insert, delete, rename or mark migration-history rows as applied on the live project.
2. **Do not** replay the 22 repository migrations against the live project or a blank project as if they were a complete history.
3. Before the recovery rehearsal, create a full, reviewed schema baseline from the live database using the Supabase CLI/backup process. Preserve the live migration ledger separately.
4. Restore the baseline, roles, data, Auth records and Storage objects into a disposable Supabase project, following `docs/disaster-recovery.md`.
5. Validate RLS, function grants, triggers, extensions, Auth sign-in, Storage access and app behaviour before considering the recovery process proven.
6. Decide on a clean forward migration strategy for future changes only after the baseline restore succeeds.

This is a **recovery/rebuildability gate**, not a reason to modify the live application schema during this audit.
