# Course enrolment foundation

## Official enrolment

An enquiry is not an enrolment. An approved mentor accepts an eligible enquiry through `public.accept_course_enquiry(uuid)`. The function derives the mentor from `auth.uid()`, verifies current approval, course ownership, enquiry status, and learner role, then creates the enrolment, snapshots the course milestones, marks the enquiry accepted, and inserts the learner notification in one transaction. Repeating acceptance for the same accepted enquiry returns its existing enrolment.

The accepted enquiry retains its original message and mentor response, with `accepted_at` and `accepted_by` recording the decision. Ordinary clients cannot set the accepted state or write enrolment records directly.

## Re-enrolment

Only one active enrolment may exist for a learner and course. Completed and cancelled enrolments remain as history and are never overwritten. A later enrolment requires a new enquiry submitted after the previous enrolment ended; its acceptance is rejected if the enquiry predates that end time. The database's partial unique index also prevents concurrent acceptances from creating multiple active enrolments.

Historical enquiries, workshops, sessions, and roadmap records are not converted into enrolments.

## Snapshots and deletion

An enrolment stores learner and mentor display-name snapshots, the course details and pricing at acceptance, its source enquiry, and its conversation reference. Course and profile references use `ON DELETE SET NULL`, preserving the enrolment and its snapshots if the source entities are removed. Each course milestone is copied to `enrollment_milestones`; later template edits or deletion do not change the learner's snapshot.

Completions reference enrolments with `ON DELETE RESTRICT`. Certificates reference completions, and audit events reference certificates, also with restrictive deletion. This preserves the provenance chain for future certificates.

## Access and phase boundary

RLS permits learners to read their own enrolments and approved mentors to read enrolments for their courses. Enrolments, milestone snapshots, completions, certificates, and audit events have no direct client write grants. Course milestone templates are readable under RLS, but client writes are intentionally disabled until the milestone-management phase. Acceptance is the only enrolment-creation path.

Certificate records have random UUID verification identifiers, but no certificates are issued in this phase. Anonymous users cannot select certificate records; public verification, certificate generation, completion approval, revocation operations, and admin UI remain future work.

## Production migrations

Phase 2 applied:

- `20261214000000_course_enrolment_certification_foundation.sql`
- `20261214000100_defer_course_milestone_writes.sql`

The production schema was inspected before application. Both migrations were previewed individually, and the post-application checks confirmed the tables, constraints, indexes, RLS policies, function grants, and migration history.
