# Course milestones and progress

## Plan templates and enrolment snapshots

Approved mentors manage a course's ordered milestone plan through `public.save_course_milestones(uuid, jsonb)`. The function verifies the authenticated mentor and course ownership, validates all milestone fields, and saves the plan atomically. A plan contains 1–30 milestones; each has instructions, an expected deliverable, required/optional status, and an evidence requirement.

The first saved plan is copied into `enrollment_milestones` for active enrolments that do not yet have snapshots. This includes Phase 2 enrolments created before a plan existed. Later template edits apply only to future enrolments. Template deletion detaches a snapshot from its source template without deleting the snapshot or submission history.

New enrolments copy the current plan in the same transaction that accepts the course enquiry. Course deletion does not delete enrolments or their milestone snapshots.

## Learner submissions and mentor review

Learners can start their own active enrolment milestones, submit a progress description, and attach up to five private PDF/JPEG/PNG/WebP evidence files (maximum 10 MB each). The storage bucket is private. Objects are scoped to learner, enrolment, milestone, and submission; participants get short-lived signed links only after RLS-authorized submission reads. Unreferenced upload objects can be deleted by their learner.

Submission attempts remain as history. An approved mentor who owns the active enrolment may approve the latest submitted attempt or request changes with actionable feedback. A revision creates a new attempt; prior descriptions, files, reviewer, decision, and feedback are retained. The snapshot row stores the current milestone status.

Database writes to milestone templates, enrolments, snapshots, and submission history are through restricted `SECURITY DEFINER` functions with an empty search path and explicit `auth.uid()`/database authorization checks; direct client table writes are not granted. Evidence objects are uploaded directly by the learner under private-bucket Storage RLS policies and checked again by the submission function. Submission and review notifications use the existing per-user notification table and deduplication key.

## Progress and phase boundary

Progress is calculated from required milestones approved by the mentor; optional milestones do not reduce the percentage. This percentage is informational only. Reaching 100% does not approve course completion and does not issue or qualify a learner for a certificate.

Course completion approval, certificate generation and verification, revocation, and administrator certificate UI remain out of scope until later phases.
