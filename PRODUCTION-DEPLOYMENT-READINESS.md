# SkillSphere production deployment

## Linked production status snapshot on 2026-12-02

The linked production project is `cvajffkwidhgmguzzzee`. At this snapshot, its migration ledger contained 33 versions through `20261201000002`, including the eight November 30 and December 1 stabilization migrations and `20261125000007_mentor_view_requesting_learners.sql`. This is a historical status only; it does not establish the current remote ledger.

The read-only inspection confirmed the applied authorization policies, the public talent RPC, the workshop registration RPC and RLS on every ordinary public table. It found zero workshop count discrepancies and zero accepted recommendations. Later repository migrations were added after this snapshot; refresh the remote ledger before preparing or applying a release.

## Current staging validation status on 2026-12-06

The repository migration `20261206000001_recommendation_publication_hardening.sql` has not been applied or validated against a staging database. The linked Supabase CLI project and authorized project listing exposed only `Skillsphere` (`cvajffkwidhgmguzzzee`), which is the production project above. Do not use it for staging validation or apply the migration until an authorized staging project reference is available and confirmed.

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

1. Build a release containing the complete checked-in migration history and matching application changes. Do not rely on the historical “33 applied / four pending” count below; verify the current remote ledger first. Keep local test credentials, environment files and local build output out of the release. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_SITE_URL` for the target at build time. Configure the canonical Auth callback URL in Supabase. For the AI features, keep `GEMINI_API_KEY` server-side and set `GEMINI_MODEL` there if the target needs a specific model. This release adds no environment variables.
2. Take a restorable database backup and preserve Storage objects. Rehearse on an isolated restore containing representative accounts, sessions, accepted recommendations, workshop registrations and roadmaps. Check foreign keys, unique constraints, grants, policies and function definitions. Capture row counts and IDs needed to verify preservation.
3. Recheck the exact target and pending versions. The following commands use the project's Supabase CLI 3.x from the repository root.

   ```powershell
   npx --no-install supabase migration list --remote=cvajffkwidhgmguzzzee
   npx --no-install supabase db query --remote=cvajffkwidhgmguzzzee --read-only "SELECT w.id, w.capacity, w.registered_count, count(r.id) AS registrations FROM public.workshops w LEFT JOIN public.workshop_registrations r ON r.workshop_id=w.id GROUP BY w.id HAVING w.registered_count <> count(r.id) OR w.registered_count > w.capacity"
   ```

   The following four files were the pending set at the recorded snapshot only. Reconcile the current command output against every checked-in migration, including `20261202000004` through `20261202000005` and `20261206000000` through `20261206000001`. Investigate any missing historical file, extra version, policy drift or workshop count discrepancy before applying. Apply only migrations confirmed pending, in timestamp order, after staging rehearsal.

   1. `20261202000000_recommendation_consent_revision.sql`
   2. `20261202000001_workshop_join_link_visibility.sql`
   3. `20261202000002_employer_contact_reply.sql`
   4. `20261202000003_review_booking_privacy.sql`
4. After explicit production approval, apply the reviewed migrations once during the coordinated rollout window and verify the ledger.

   ```powershell
   npx --no-install supabase db push --remote=cvajffkwidhgmguzzzee --skip-vault
   npx --no-install supabase migration list --remote=cvajffkwidhgmguzzzee
   ```

5. Compare preserved row counts and identifiers. The following read-only reconciliation should return zero rows. Confirm PostgREST has loaded `submit_student_recommendation`, the four-argument `respond_to_student_recommendation`, `list_public_talent`, `reply_to_employer_contact_request` and the replacement `workshop_join_links`.

   ```sql
   SELECT w.id, w.registered_count, count(r.id) AS actual
   FROM public.workshops w LEFT JOIN public.workshop_registrations r ON r.workshop_id = w.id
   GROUP BY w.id
   HAVING w.registered_count <> count(r.id) OR w.registered_count > w.capacity;
   ```

6. Promote the prepared application deployment and confirm the production domain serves that release. Have users reload open sessions. Monitor API errors, PostgREST permissions, Auth callbacks and provider availability before opening traffic.
7. If any step fails, inspect the ledger to identify the last committed version and keep affected traffic paused. Apply a reviewed forward correction or use the rehearsed recovery procedure. Replaying historical DDL or restoring broad grants can undo ownership and publication protections.

## Local verification

Use a disposable Supabase project with its own project ID, ports and workdir. Set `SKILLSPHERE_TEST_URL`, `SKILLSPHERE_TEST_ANON_KEY` and `SKILLSPHERE_TEST_SERVICE_KEY` from **that local project's** status. Set `SKILLSPHERE_TEST_STATE` to a new file outside the repo. It contains generated account credentials.

- Run `node supabase/tests/stabilization.mjs prepare` to create isolated mentor, learner and admin fixtures and a workshop with 19 reservations. To exercise the upgrade from the recorded production snapshot, prepare on `20261201000002`, then apply every later migration in timestamp order in the isolated project.
- Run `node supabase/tests/stabilization.mjs verify` once per fixture. It tests actual Auth sign-ins, persistence, public projections, authorization, the last-seat race, cancellation, reviews, notifications, messages, settings and AI quotas.
- Run `supabase/tests/security_hardening.sql` with local psql and `ON_ERROR_STOP`. It rolls back its fixtures. For `node supabase/tests/storage_api.mjs`, also set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the local instance. The isolated Auth configuration must allow confirmed local test signups.
- Run `npm run lint`, `npm run typecheck` and `npm run build`. For browser tests, build and serve with both public Supabase variables pointing at the local project. Set `SKILLSPHERE_TEST_APP` to that loopback app, and install Playwright Core and Chromium in a test environment. `SKILLSPHERE_PLAYWRIGHT` can point at its `index.mjs`, and `SKILLSPHERE_CHROMIUM` can select a browser executable.
- Stop any test server using the same `.next` directory before rebuilding. Restart it after the build so the server and its fingerprinted assets use the same release.
- Run `node supabase/tests/browser_flows.mjs recommendations workshops roadmaps authFlows dashboards sessions mentorOnboarding`. Set `SKILLSPHERE_TEST_MAIL` to the local Mailpit URL to exercise delivered confirmation and recovery emails. Use the test app's actual origin as its site URL and allow its callback URL in local Supabase Auth. Resent confirmations that return a fragment finish with a normal sign-in. PKCE and token-hash callbacks establish the session on the server.
- For a separate provider check run the `ai` suite. An offline run can use `node supabase/tests/gemini_fixture.mjs`, a dummy Gemini key, `GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:3188` on the test app and `SKILLSPHERE_TEST_FIXTURE_AI=1` on the test runner. A real provider run uses the deployed model configuration and checks the persisted response.

## Manual staging checklist

- Use an anonymous window, two separate learner accounts, an approved mentor, and an administrator. Sign up, confirm email, sign in, sign out, and recover a password. Submit a mentor application, have the admin verify and approve it, publish the mentor profile, and check discovery and saved mentors.
- Request a session as a learner. Confirm that the assigned mentor can accept, decline and mark sessions complete, that the requesting learner can cancel, and that unrelated accounts cannot read or change the record. Check the corresponding notifications and exchange messages between participants.
- Create, edit and withdraw a recommendation as the mentor. Compare the edited content to the Supabase row after reloading and signing back in. Keep an older version open in the learner's profile during an edit, then attempt consent from that view and confirm the page reloads the newer revision for review. Use the admin screen to remove a separate recommendation and confirm the audit log.
- Complete the learner profile, accept the current recommendation and enable employer visibility. Find the learner as a guest and as a signed-in visitor. Inspect the payload for public fields only. Disable visibility, decline consent, or moderate the recommendation, and verify exclusion after reload. Confirm that unrelated and incomplete learner profiles are absent. Send employer inquiries as a guest and as a signed-in visitor. Check that the signed-in sender receives one in-app reply and that the learner can use the guest's email address for follow-up.
- Publish a workshop and compare registered and remaining counts from both learner accounts. When one seat remains, submit both registrations together and confirm exactly one reservation is added. Retry the winning registration, cancel it, and confirm the second learner can fill the released seat. Attempt to lower capacity below existing reservations and verify those reservations remain. Check in-person details and meeting links for authorized viewers.
- Check the learner, mentor and admin dashboards with real records and with empty states. Generate two personal roadmaps, open each from My Progress, reload the selected roadmap, and verify that another learner cannot open it. Mark progress and check the persisted result. Check the public example, AI Career Advisor, notifications, and admin display-name updates after refresh. Post, edit and remove a review as an eligible learner. Check that the public review payload omits booking references. Confirm learners and mentors cannot open or write the admin settings.
