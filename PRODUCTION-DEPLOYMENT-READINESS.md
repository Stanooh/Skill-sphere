# SkillSphere production deployment

## Linked production status snapshot on 2026-12-02

The linked production project is `cvajffkwidhgmguzzzee`. At this snapshot, its migration ledger contained 33 versions through `20261201000002`, including the eight November 30 and December 1 stabilization migrations and `20261125000007_mentor_view_requesting_learners.sql`. This is a historical status only; it does not establish the current remote ledger.

The read-only inspection confirmed the applied authorization policies, the public talent RPC, the workshop registration RPC and RLS on every ordinary public table. It found zero workshop count discrepancies and zero accepted recommendations. Later repository migrations were added after this snapshot; refresh the remote ledger before preparing or applying a release.

## Recommendation publication migration status on 2026-12-06

The production project was inspected read-only on 2026-12-06. Its current migration ledger has 40 versions applied through `20261206000000`; `20261206000001_recommendation_publication_hardening.sql` is the only local migration shown as pending. `supabase db push --dry-run --remote=cvajffkwidhgmguzzzee --skip-vault` also listed only this migration. This is a point-in-time result; repeat the project-reference, ledger, and dry-run checks immediately before any approved release.

The live schema contains the expected recommendation columns, profile foreign keys with `ON DELETE CASCADE`, and status/moderation checks. RLS is enabled on recommendations, learner profiles, profiles, sessions, notifications, and mentor profiles. The existing recommendation policies allow participant/admin reads, approved mentor edits, mentor withdrawal, and approved mentor insertion; effective authenticated column-level insertion is currently present and is removed by the pending migration. Anonymous direct recommendation reads, anonymous learner-profile reads, and anonymous profile-email reads are denied. The 4-argument versioned learner-consent RPC and privacy-filtered `list_public_talent` RPC are installed with the expected authenticated/public execution boundaries. The current notification trigger fires only on insert, and recommendations are not currently in `supabase_realtime`.

The production recommendation table currently contains one pending recommendation, no accepted or declined recommendations, and no duplicate mentor/learner pairs. These aggregate counts do not identify learners. The migration does not rewrite or delete existing rows. It creates a non-unique lookup index, replaces the submission path with an authenticated approved-mentor-checked idempotent RPC, revokes direct inserts, replaces the recommendation notification trigger so material edits notify learners, and adds the table to `supabase_realtime` when that publication exists. The RPC reuses the latest row for a mentor/learner pair; it does not clean up any legacy duplicates. Content edits continue to reset learner consent through the existing versioning trigger. Public visibility remains governed by learner consent and profile eligibility.

Deploy the matching application and database migrations as one coordinated release. The current application calls the new submission RPC, so deploying it before this migration makes new submissions fail. Applying this migration before deploying the matching application breaks older clients that directly insert recommendation rows. The existing one pending recommendation is left unchanged and remains unpublished. No migration has been applied; wait for explicit production approval.

## Migration dependencies

| Versions in order | Objects and deployment considerations |
| --- | --- |
| 20261118000000–003 | Baseline tables, profile authorization, mentor workflow and Storage policies. Requires Supabase Auth and Storage. The checked-in schema exports document the historical baseline. |
| 20261119000000–001 | Optional skill evidence, mentor onboarding, notifications and mentor profile activation. Builds on the mentor triggers. |
| 20261120000000–002 | Learner profiles, AI conversations, roadmaps and progress, transactional skill submission and notification event keys. Some historical policies use plain `CREATE POLICY`. |
| 20261122000000 | Skill catalogue, conversations, messaging and Realtime. The skill taxonomy is application reference data. |
| 20261124000000–007 | Workshops, registrations, sessions, saved mentors, recommendations, contacts, audit logs, self-deletion, ratings, admin policies and mentor publication. The historical rating migration recalculates real aggregates. Later policies and grants supersede earlier versions. |
| 20261125000000, 001, 003–007 | Availability, profile trigger and upsert corrections, notification functions, progress triggers, talent consent, contacts, Realtime and mentor access to requesting learners. There is no local or recorded version ending in 002 in this group. |
| 20261130000000 | Session transitions and ownership, recommendation authoring and consent, admin moderation, audit grants and nonrecursive profile updates. Edits require learner consent again. |
| 20261130000001 | Public talent projection, contact eligibility and audited visibility revocation. Public reads require an opted-in, complete learner profile and an accepted, non-hidden recommendation from an approved mentor. |
| 20261130000002 | Workshop counter backfill, capacity constraint, booking trigger, registration RPC, protected meeting links and workshop form columns. Locks workshops and registrations while counting. It aborts if any workshop is already over capacity. Resolve discrepancies with the organizer while preserving reservations. |
| 20261130000003 | Validated administrator display-name changes and the existing admin account-removal action. Removal checks role and target and writes an audit record in the same transaction. |
| 20261130000004 | Corrects the mentor submission RPC and review-field trigger. Restricts notification creation to database events and pins function search paths. |
| 20261201000000 | Narrows inherited table privileges, scopes rating eligibility to the caller, aligns public mentor counts, reserves hourly AI attempts atomically, and saves career exchanges transactionally. Requests to the provider consume an attempt, including provider failures. |
| 20261201000001 | Restricts application review columns and late skill additions, checks current approval for mentor publication, and provides exact administrator dashboard counts independent of the API row limit. |
| 20261201000002 | Reserves publication opt-in for the learner. Administrators can revoke visibility through the audited RPC. Both session participants receive an accurately attributed notification when an administrator cancels a session. |
| 20261202000000 | Introduces `respond_to_student_recommendation`. The associated learner can record or withdraw consent for the revision they reviewed. The database advances the revision on every update and requires new consent after a content edit. |
| 20261202000001 | Restricts registered learners' access to workshop meeting links to published and completed workshops. Organizers and admins retain access through the RPC. |
| 20261202000002 | Introduces `reply_to_employer_contact_request` with a per-send operation ID. The transaction records the reply, any in-app message, and the operation ID together. Direct status changes can close an inquiry. |
| 20261202000003 | Replaces table-wide review reads with a field projection and validates optional booking references at insert. Existing references remain available to the database. |
| 20261202000004 | Adds private mentor-certification evidence and validated, role-checked operations for attaching, removing and reviewing documents. |
| 20261202000005 | Adds complete-recommendation validation, a consent-aware public talent projection, and a learner RPC that can accept a current recommendation revision and opt into discovery atomically. |
| 20261206000000 | Adds the learner-facing mentor recommendation projection; it does not change recommendation publication. |
| 20261206000001 | Routes mentor recommendation submissions through an authorized, idempotent database function, prevents direct inserts, notifies learners of edited revisions, and publishes participant-scoped recommendation changes to Realtime. |

These later migrations change Data API permissions and function availability. In particular, the current client calls the four-argument `respond_to_student_recommendation` function from `20261202000005`; the historical ledger snapshot above predates it. Older clients that update consent or reply fields directly, request every review column, or insert recommendation rows directly will receive permission errors. Prepare the matching frontend deployment before the migration window, promote it immediately after the database update, and have users reload after rollout.

## Release sequence

1. Prepare and validate the application release. Keep local test credentials, environment files and build output out of the release. No new environment variables are introduced; continue using `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, and the existing server-only Gemini configuration where applicable.
2. Before approval, take a restorable production database backup using the configured Supabase backup/PITR facilities. Preserve Storage objects and capture relevant recommendation row counts/IDs, grants, policies and function definitions. The migration itself does not delete or rewrite existing rows, but it changes insert permissions and replaces functions/triggers; rollback should be a reviewed forward migration, not a blind replay or broad grant restoration.
3. Positively verify the target is production `cvajffkwidhgmguzzzee`, then inspect the current full migration ledger. Compare it with every checked-in migration and investigate missing versions, unknown versions, schema drift and workshop counter discrepancies before proceeding:

   ```powershell
   npx --no-install supabase projects list --output-format json
   npx --no-install supabase migration list --remote=cvajffkwidhgmguzzzee
   npx --no-install supabase db query --remote=cvajffkwidhgmguzzzee --read-only "SELECT w.id, w.capacity, w.registered_count, count(r.id) AS registrations FROM public.workshops w LEFT JOIN public.workshop_registrations r ON r.workshop_id=w.id GROUP BY w.id HAVING w.registered_count <> count(r.id) OR w.registered_count > w.capacity"
   ```

   Do not rely on the December 2 ledger snapshot. `db push` applies every local migration missing from the target ledger, not only the recommendation migration. Resolve the entire pending set in timestamp order and ensure the application build is compatible with every pending version.
4. Preview the actual migration plan and review the CLI's printed target and complete migration list:

   ```powershell
   npx --no-install supabase db push --dry-run --remote=cvajffkwidhgmguzzzee --skip-vault
   ```

   Stop if the target is not exactly `cvajffkwidhgmguzzzee`, if the plan includes unexpected migrations, or if any earlier dependency is missing. Do not use `--include-all` to bypass migration history mismatches.
5. After explicit production approval, schedule the coordinated rollout. Apply the reviewed migrations once, during the change window:

   ```powershell
   npx --no-install supabase db push --remote=cvajffkwidhgmguzzzee --skip-vault
   npx --no-install supabase migration list --remote=cvajffkwidhgmguzzzee
   ```

   This is the production-changing step. Do not execute it until approval and the preview/ledger review above are complete.
6. Deploy the matching application immediately after the database migrations. Confirm the ledger records all expected versions and verify PostgREST exposes `submit_student_recommendation`, the four-argument `respond_to_student_recommendation`, and `list_public_talent`. With authorized real accounts, verify submission, learner consent for the current recommendation version, profile completeness and visibility gates, withdrawal/moderation exclusion, and the public projection's permitted fields. Compare preserved recommendation identifiers/counts with the pre-change capture.
7. Monitor API/PostgREST errors and the recommendation notification flow. If migration or application rollout fails, pause the rollout, inspect the ledger to identify the last committed version, and use the rehearsed backup/forward-fix procedure. Never restore broad grants or replay historical DDL as a shortcut.

## Local verification

Use a disposable Supabase project with its own project ID, ports and workdir. Set `SKILLSPHERE_TEST_URL`, `SKILLSPHERE_TEST_ANON_KEY` and `SKILLSPHERE_TEST_SERVICE_KEY` from **that local project's** status. Set `SKILLSPHERE_TEST_STATE` to a new file outside the repo. It contains generated account credentials.

- Run `node supabase/tests/stabilization.mjs prepare` to create isolated mentor, learner and admin fixtures and a workshop with 19 reservations. To exercise the upgrade from the recorded production snapshot, prepare on `20261201000002`, then apply every later migration in timestamp order in the isolated project.
- Run `node supabase/tests/stabilization.mjs verify` once per fixture. It tests actual Auth sign-ins, persistence, public projections, authorization, the last-seat race, cancellation, reviews, notifications, messages, settings and AI quotas.
- Run `supabase/tests/security_hardening.sql` with local psql and `ON_ERROR_STOP`. It rolls back its fixtures. For `node supabase/tests/storage_api.mjs`, also set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the local instance. The isolated Auth configuration must allow confirmed local test signups.
- Run `npm run lint`, `npm run typecheck` and `npm run build`. For browser tests, build and serve with both public Supabase variables pointing at the local project. Set `SKILLSPHERE_TEST_APP` to that loopback app, and install Playwright Core and Chromium in a test environment. `SKILLSPHERE_PLAYWRIGHT` can point at its `index.mjs`, and `SKILLSPHERE_CHROMIUM` can select a browser executable.
- Stop any test server using the same `.next` directory before rebuilding. Restart it after the build so the server and its fingerprinted assets use the same release.
- Run `node supabase/tests/browser_flows.mjs recommendations workshops roadmaps authFlows dashboards sessions mentorOnboarding`. Set `SKILLSPHERE_TEST_MAIL` to the local Mailpit URL to exercise delivered confirmation and recovery emails. Use the test app's actual origin as its site URL and allow its callback URL in local Supabase Auth. Resent confirmations that return a fragment finish with a normal sign-in. PKCE and token-hash callbacks establish the session on the server.
- For a separate provider check run the `ai` suite. An offline run can use `node supabase/tests/gemini_fixture.mjs`, a dummy Gemini key, `GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:3188` on the test app and `SKILLSPHERE_TEST_FIXTURE_AI=1` on the test runner. A real provider run uses the deployed model configuration and checks the persisted response.

## Manual application verification checklist

- Use an anonymous window, two separate learner accounts, an approved mentor, and an administrator. Sign up, confirm email, sign in, sign out, and recover a password. Submit a mentor application, have the admin verify and approve it, publish the mentor profile, and check discovery and saved mentors.
- Request a session as a learner. Confirm that the assigned mentor can accept, decline and mark sessions complete, that the requesting learner can cancel, and that unrelated accounts cannot read or change the record. Check the corresponding notifications and exchange messages between participants.
- Create, edit and withdraw a recommendation as the mentor. Compare the edited content to the Supabase row after reloading and signing back in. Keep an older version open in the learner's profile during an edit, then attempt consent from that view and confirm the page reloads the newer revision for review. Use the admin screen to remove a separate recommendation and confirm the audit log.
- Complete the learner profile, accept the current recommendation and enable employer visibility. Find the learner as a guest and as a signed-in visitor. Inspect the payload for public fields only. Disable visibility, decline consent, or moderate the recommendation, and verify exclusion after reload. Confirm that unrelated and incomplete learner profiles are absent. Send employer inquiries as a guest and as a signed-in visitor. Check that the signed-in sender receives one in-app reply and that the learner can use the guest's email address for follow-up.
- Publish a workshop and compare registered and remaining counts from both learner accounts. When one seat remains, submit both registrations together and confirm exactly one reservation is added. Retry the winning registration, cancel it, and confirm the second learner can fill the released seat. Attempt to lower capacity below existing reservations and verify those reservations remain. Check in-person details and meeting links for authorized viewers.
- Check the learner, mentor and admin dashboards with real records and with empty states. Generate two personal roadmaps, open each from My Progress, reload the selected roadmap, and verify that another learner cannot open it. Mark progress and check the persisted result. Check the public example, AI Career Advisor, notifications, and admin display-name updates after refresh. Post, edit and remove a review as an eligible learner. Check that the public review payload omits booking references. Confirm learners and mentors cannot open or write the admin settings.
