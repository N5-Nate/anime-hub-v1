# MUGENATE Controlled Beta Testing Plan

## Purpose
Run a small, invite-only beta to validate the real user experience before wider release. Beta access is for testing and feedback; it is not a public launch.

## Current release posture
- Desktop backdrop settings are a desktop-only beta feature; mobile backdrop redesign remains deliberately deferred.
- The app is hosted on GitHub Pages and uses Supabase for accounts and data.
- Account isolation, public/private profile visibility, owner role checks, archive isolation and core catalogue flows have had automated or database-level checks.
- The encrypted OneDrive backup workflow has completed successfully, including upload and checksum verification.
- A full restore into a disposable Supabase project has **not** yet been rehearsed.
- The profile-avatar crop editor has passed the latest real iPhone interaction and save/refresh acceptance check.
- Desktop backdrop styling now covers the fixed left navigation as well as the main content canvas; CI and manual desktop acceptance remain required before beta sign-off.
- Google OAuth is not required for beta. Use the existing email/password account flow.

## Cohort and access
1. Start with 3–5 trusted testers, then expand to 8–12 only after the first round is clean.
2. Each tester should use their own email/password account and their own collection. Do not share accounts.
3. Give testers the normal Member experience. Do not grant Developer or Owner roles for routine testing.
4. Keep the Owner account private. Use the owner dashboard only for account support, moderation and test administration.
5. Confirm each tester can complete email verification and sign in before sending the test plan.
6. Do not ask testers to send passwords, recovery codes, session tokens or private account information.

## Tester journey
- Create an account, verify the email, sign out and sign back in.
- Browse as a guest, then create a personal collection.
- Add anime from Discover and check the title, artwork and synopsis.
- Track episodes, seasons, specials and films; refresh and confirm progress persists.
- Edit the profile: username, display name, bio and avatar. Test the crop editor from both Overview and Settings.
- Change profile visibility and collection visibility; check the public profile in a signed-out/private browser.
- Change theme colours and, on desktop, background style, intensity, movement and theme-colour integration.
- Archive an anime, inspect its poster and season-by-season progress before restoring, then confirm all progress remains intact.
- Try password recovery and report whether the email arrives.
- Submit feedback through the in-app feedback route if enabled for the account.

## What testers should report
For every issue, ask for:
- Device and browser (include browser version if possible).
- The page or feature they were using.
- Steps to reproduce, in order.
- What they expected and what happened instead.
- Approximate time and a screenshot with email addresses or other private details hidden.

Never ask testers to share passwords, verification links, recovery codes, API keys or private browsing data.

## Beta acceptance gates
- [ ] Required GitHub Actions checks pass on the exact release commit.
- [ ] GitHub Pages deployment succeeds for that commit.
- [ ] Owner and normal-member sign-in journeys pass with real accounts.
- [ ] Profile avatar crop editor works from Overview and Settings; save and refresh preserve the crop.
- [ ] Public and private profile visibility behave correctly when signed out.
- [ ] Collection, episode, film/special progress and archive/restore persist after refresh; archived details can be inspected without restoring.
- [ ] A member cannot view another member's private collection or change roles.
- [ ] Desktop backdrop controls save and reload; the left navigation and content gutters visibly respond at each intensity; mobile appearance remains unchanged.
- [ ] Feedback can be submitted and reviewed by the intended staff roles.
- [ ] Latest encrypted backup completes and its checksum is verified.
- [ ] Owner knows the recovery procedure and has a separate copy of the recovery material.
- [ ] Tester invitation message and feedback route are ready.

## Suggested first-round schedule
- Day 1: 3–5 testers, account setup and first impressions.
- Days 2–3: focused collection, profile, privacy and progress checks.
- Day 4: owner reviews feedback, triages blockers and confirms fixes.
- Day 5: retest fixes and decide whether to expand the cohort.

## Severity guide
- **Blocker:** sign-in failure, data loss, cross-account data exposure, privilege escalation.
- **High:** core collection/profile flow broken or progress not saved.
- **Medium:** feature works with a workaround or has a clear usability defect.
- **Low:** cosmetic issue or minor wording/layout polish.

Do not expand the cohort while any blocker or high-severity data/security issue remains open.

## Founding Member incentive programme
- Maximum cohort: 12 permanent Founding Members.
- Award status only after meaningful beta participation and feedback; account creation alone does not qualify.
- Rewards: permanent Founding Member badge, exclusive Founders theme, profile frame and priority early access to selected features.
- Rewards are cosmetic/recognition only and never grant elevated roles, moderation powers or access to another member's data.
- The Owner awards places from the Owner workspace by username. The database enforces the 12-place cap, prevents duplicate awards and protects the award action behind Owner/Administrator authorization.
- The first 12 places are numbered in award order. Status is permanent and is retained after the beta closes.
