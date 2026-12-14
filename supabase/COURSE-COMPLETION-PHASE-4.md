# Mentor-approved course completion

## Lifecycle

Course completion uses an append-only `course_completion_requests` history table with:

- `pending_review`
- `approved`
- `rejected`

The existing `course_completions` table remains the unique authoritative approval record for an enrolment. It is not used as the request or rejection state table, and no certificate table is created or modified.

## Eligibility

`request_course_completion(enrollment_id)` recalculates eligibility from the enrolment and its milestone snapshots. It requires:

- the authenticated learner owns the active enrolment;
- at least one required milestone exists;
- every required snapshot has `status = 'approved'`;
- no existing approved completion record;
- no existing pending request.

Optional milestones do not affect eligibility. Rejected requests do not block a later request. A course with no required milestones cannot request final review.

## Approval and rejection

The approved mentor who owns the course and enrolment can approve or reject only the latest pending request for that enrolment. Approval rechecks database eligibility, inserts exactly one `course_completions` record through the enrolment unique constraint, marks the request approved, and marks the enrolment completed.

Rejection requires 20–4,000 characters of feedback, preserves the request, records the mentor and decision time, and leaves the enrolment active so the learner can address the issue and submit again.

All completion writes use narrow security-definer RPCs with an empty search path. Learners and mentors have no direct insert/update/delete grants on the request or completion tables.

## Notifications

Learners receive approved/rejected completion notifications. Mentors receive a completion-review request notification. Each notification uses the existing `notifications` table and a deduplicated `event_key`.
