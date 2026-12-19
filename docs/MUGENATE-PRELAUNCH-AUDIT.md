# MUGENATE pre-launch audit

Last reviewed: 2026-12-19
Scope: draft application branch and connected Supabase project. This is a pre-launch engineering review, not a production release approval.

## Release state

- Pull request #30 targets `main` from `rebrand/mugenate-theme-system` and remains draft, open and unmerged.
- Current head: `269ccd2ba207d55469e188ec6b0926b63a700230`.
- Automated validation and role-infrastructure workflows both completed successfully on this head.
- Do not merge or deploy until the outstanding device/security/permission checks are reviewed and the Owner explicitly approves.
- The approved MUGENATE artwork pack is integrated under `assets/brand/` and is the source of truth; no alternate logo artwork is used.

## Completed code-side checks

- Browser JavaScript syntax checks pass.
- Browser smoke suite passes, including guest navigation, guest collection persistence, archive/restore, settings/theme persistence, responsive layouts and service-worker update behaviour.
- Catalogue Edge Function type-check and catalogue regression tests pass.
- Role-infrastructure validation passes.
- Existing browser storage namespaces remain unchanged for compatibility.
- Frontend uses a Supabase publishable key; the TMDB and service-role credentials are read from Edge Function secrets rather than embedded in browser code.
- The public catalogue Edge Function has an origin allow-list, request-method checks and server-side rate limiting.
- Public profile fields are escaped before HTML insertion; avatar/banner URLs are restricted to HTTPS; YouTube video IDs are pattern-validated before iframe construction.

## Accessibility improvements made on the draft

- Added accessible names to the Discover title search, studio filter and library search.
- Added a consistent keyboard `:focus-visible` indicator for links, buttons, form controls, summaries and tabindex controls.
- Added reduced-motion support.
- Added a browser regression test that checks visible form controls and buttons for accessible names and checks the focus/reduced-motion baseline.
- Updated the stylesheet cache token and service-worker cache version together.

## Supabase review (read-only)

The connected project is active and healthy. Live RLS policies were inspected for the core collection, archive, profile, role, feedback and avatar-storage tables.

- `anime_entries` and `anime_archive`: authenticated access is constrained to the caller's own `user_id`; write policies also require an active account.
- `profiles`: direct row access is limited to the caller's own profile. Public profile access is through the narrow `get_public_anime_profile` RPC.
- `user_roles`: members can read their own role; privileged role changes are routed through server-side functions.
- Feedback tables: member identifiers are column-restricted; internal notes are role-gated; vote state is returned through a member-specific RPC.
- Private role/permission tables, activity logs and catalogue rate-limit storage have RLS enabled and no direct member policies, giving them default-deny client access. Privileged functions provide the required narrow operations.
- Authenticated-callable `SECURITY DEFINER` RPCs are flagged by the generic Supabase advisor. The checked owner-management and staff-management functions perform server-side owner/permission checks; member state functions bind their results to `auth.uid()`. Trigger-only functions are not granted to client roles.
- `get_public_anime_profile` is intentionally callable by `anon` so public profile links work. It returns data only for profiles explicitly marked public; collection rows are included only when collection visibility is enabled. This is an intentional exception to the generic public-`SECURITY DEFINER` warning.

### Remaining security action before public launch

- Supabase currently reports **Leaked Password Protection disabled**. The current Free plan does not include this protection, so it cannot be enabled without changing plans. Treat this as a documented launch limitation: consider a plan upgrade before public registration; if remaining on Free, retain email confirmation, enforce strong passwords, keep auth rate limits in place and monitor abuse. This is a project-plan limitation, not a repository change.

## Low-priority database performance observations

Supabase reports seven unindexed foreign-key relationships on the newer role/account-control tables and five indexes that have not yet been used. These are performance advisories, not evidence of broken access control. No live database schema or index changes were made during this audit. Review index candidates against actual query patterns before adding indexes; do not drop unused indexes solely because the project is still early in its usage.

## Brand integration completed

- The 10 approved artwork exports are present under `assets/brand/` with the expected filenames and dimensions; the brand validation script is included in CI.
- The approved emblem and wordmark are applied to the public landing, desktop sidebar, compact mobile header and profile surfaces.
- Favicon, PWA and Apple touch icon references use the supplied original exports.
- The service worker precaches the MUGENATE assets and clears older Anime Hub/MUGENATE caches on activation.
- The manifest declares MUGENATE, standalone display mode and the approved 192px/512px install icons.
- Automated project-path and browser smoke coverage passes; real-device install appearance still requires owner verification.

## Responsive and theme audit notes

- Existing responsive CSS includes desktop, intermediate tablet and mobile breakpoints, including narrower-phone rules.
- The page declares `viewport-fit=cover`; existing mobile CSS accounts for both top and bottom iPhone safe-area insets, including standalone/PWA mode.
- The existing automated suite exercises responsive viewports and theme persistence. Automated WCAG AA checks now cover each preset's accent against the page background and panels, plus button text against both gradient stops; the custom builder also checks every available accent combination. This does not establish contrast for every text/control pairing or pixel-perfect visual correctness, which still require rendered-device review.
- The mobile bottom navigation uses equal-flex links and a safe-area-aware fixed bar. No navigation geometry was changed in this audit.

## Release gates still outstanding

- Owner review on a real iPhone, including top safe area, compact header, bottom navigation, settings, profile and public profile; confirm Add to Home Screen icon and launch appearance.
- Review tablet and desktop rendering on the actual target devices. Automated responsive viewport tests are not a substitute for this visual sign-off.
- Decide whether public registration will remain on the Free Supabase plan with Leaked Password Protection unavailable, or upgrade before opening registration.
- Verify Owner, Tester and normal-member permissions with the intended real accounts on device.
- Complete encrypted off-site backup configuration and a disposable-project recovery rehearsal separately; these are not prerequisites for PWA installation but remain operational-readiness work.
- Obtain explicit Owner approval before merging or deploying.

## Additional account and deployment observations

- The browser client uses Supabase's default persistent session storage. Closing and reopening the browser does not itself guarantee a sign-out; token refresh can keep a valid session alive. A short idle/close timeout is not currently enforced in the client. Treat the desired session lifetime as a product/security decision before changing it, because it affects every member and installed-PWA behaviour.
- The live Supabase migration ledger contains 31 applied versions; the repository contains 22 SQL migration files. A direct inventory found 18 exact version/file matches, 13 live ledger versions without an exact-version file, and four repository files without an exact-version ledger entry. Two of the 13 unmatched live rows have same-name files under different timestamps (`first_time_discovery_onboarding` and `expand_profile_theme_key_constraint`); the remaining 11 have no same-name SQL file in the repository. The two unmatched repository files are the initial `profiles` and `profile_avatars_and_username_check` migrations. These counts describe filename/version alignment only, not proof of schema drift: the current live schema may already contain the effects. The original SQL for the missing historical migrations was not recoverable from the current repository history. Do not replay, rename, delete or repair live migration-history rows. Before a fresh-project rehearsal, generate and review a complete schema baseline from the live database, then restore and validate against a disposable project using the backup runbook. See `docs/MIGRATION-RECONCILIATION.md`.
