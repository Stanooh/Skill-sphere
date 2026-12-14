BEGIN;

ALTER TABLE public.course_milestones
  ADD COLUMN expected_deliverable text NOT NULL DEFAULT ''
    CHECK (char_length(expected_deliverable) <= 1000),
  ADD COLUMN requires_evidence boolean NOT NULL DEFAULT false;

ALTER TABLE public.enrollment_milestones
  ADD COLUMN expected_deliverable_snapshot text NOT NULL DEFAULT ''
    CHECK (char_length(expected_deliverable_snapshot) <= 1000),
  ADD COLUMN requires_evidence_snapshot boolean NOT NULL DEFAULT false;

ALTER TABLE public.enrollment_milestones
  DROP CONSTRAINT enrollment_milestones_status_check,
  DROP CONSTRAINT enrollment_milestones_check,
  ADD CONSTRAINT enrollment_milestones_status_check
    CHECK (status IN ('not_started', 'in_progress', 'submitted', 'changes_requested', 'approved')),
  ADD CONSTRAINT enrollment_milestones_review_state_check
    CHECK ((status = 'approved') = (completed_at IS NOT NULL));

CREATE TABLE public.course_milestone_submissions (
  id uuid PRIMARY KEY,
  enrollment_milestone_id uuid NOT NULL
    REFERENCES public.enrollment_milestones(id) ON DELETE CASCADE,
  submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  description text NOT NULL
    CHECK (char_length(btrim(description)) BETWEEN 20 AND 4000),
  evidence_paths text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (cardinality(evidence_paths) <= 5),
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'changes_requested', 'approved')),
  reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  mentor_feedback text CHECK (mentor_feedback IS NULL OR char_length(mentor_feedback) <= 4000),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enrollment_milestone_id, attempt_number),
  CHECK (
    (status = 'submitted' AND reviewer_id IS NULL AND reviewed_at IS NULL)
    OR (
      status IN ('changes_requested', 'approved')
      AND reviewer_id IS NOT NULL
      AND reviewed_at IS NOT NULL
    )
  ),
  CHECK (
    status <> 'changes_requested'
    OR NULLIF(btrim(mentor_feedback), '') IS NOT NULL
  )
);

CREATE INDEX course_milestone_submissions_history_idx
  ON public.course_milestone_submissions (enrollment_milestone_id, attempt_number DESC);
CREATE INDEX course_milestone_submissions_review_queue_idx
  ON public.course_milestone_submissions (status, submitted_at)
  WHERE status = 'submitted';

ALTER TABLE public.course_milestone_submissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enrollment participants can read milestone submissions"
  ON public.course_milestone_submissions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.enrollment_milestones AS milestone
      JOIN public.course_enrollments AS enrollment
        ON enrollment.id = milestone.enrollment_id
      WHERE milestone.id = enrollment_milestone_id
        AND (
          enrollment.learner_id = (SELECT auth.uid())
          OR (
            enrollment.mentor_id = (SELECT auth.uid())
            AND public.is_approved_mentor((SELECT auth.uid()))
          )
        )
    )
  );

REVOKE ALL ON public.course_milestone_submissions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_milestone_submissions TO authenticated;

INSERT INTO storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
VALUES (
  'course-milestone-evidence',
  'course-milestone-evidence',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
);

CREATE POLICY "Learners upload evidence to their active enrolments"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'course-milestone-evidence'
    AND cardinality(storage.foldername(name)) = 4
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND storage.filename(name) ~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](pdf|jpg|jpeg|png|webp)$'
    AND EXISTS (
      SELECT 1
      FROM public.course_enrollments AS enrollment
      JOIN public.enrollment_milestones AS milestone
        ON milestone.enrollment_id = enrollment.id
      WHERE enrollment.id::text = (storage.foldername(name))[2]
        AND milestone.id::text = (storage.foldername(name))[3]
        AND enrollment.learner_id = (SELECT auth.uid())
        AND enrollment.status = 'active'
    )
  );

CREATE POLICY "Enrolled learners and approved mentors read submitted evidence"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'course-milestone-evidence'
    AND cardinality(storage.foldername(name)) = 4
    AND EXISTS (
      SELECT 1
      FROM public.course_milestone_submissions AS submission
      JOIN public.enrollment_milestones AS milestone
        ON milestone.id = submission.enrollment_milestone_id
      JOIN public.course_enrollments AS enrollment
        ON enrollment.id = milestone.enrollment_id
      WHERE submission.id::text = (storage.foldername(name))[4]
        AND milestone.id::text = (storage.foldername(name))[3]
        AND enrollment.id::text = (storage.foldername(name))[2]
        AND name = ANY (submission.evidence_paths)
        AND (
          enrollment.learner_id = (SELECT auth.uid())
          OR (
            enrollment.mentor_id = (SELECT auth.uid())
            AND public.is_approved_mentor((SELECT auth.uid()))
          )
        )
    )
  );

CREATE POLICY "Learners can delete unreferenced evidence uploads"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'course-milestone-evidence'
    AND cardinality(storage.foldername(name)) = 4
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND EXISTS (
      SELECT 1
      FROM public.course_enrollments AS enrollment
      JOIN public.enrollment_milestones AS milestone
        ON milestone.enrollment_id = enrollment.id
      WHERE enrollment.id::text = (storage.foldername(name))[2]
        AND milestone.id::text = (storage.foldername(name))[3]
        AND enrollment.learner_id = (SELECT auth.uid())
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.course_milestone_submissions AS submission
      WHERE name = ANY (submission.evidence_paths)
    )
  );

CREATE OR REPLACE FUNCTION public.save_course_milestones(
  p_course_id uuid,
  p_milestones jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mentor_id uuid := (SELECT auth.uid());
  v_course public.mentor_courses%ROWTYPE;
  v_item record;
  v_id_count integer;
  v_distinct_id_count integer;
  v_saved_count integer := 0;
BEGIN
  IF v_mentor_id IS NULL
    OR NOT public.is_approved_mentor(v_mentor_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = v_mentor_id AND role = 'mentor'
    ) THEN
    RAISE EXCEPTION 'Only an approved mentor can manage course milestones.'
      USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_milestones) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A course milestone plan must be a JSON array.'
      USING ERRCODE = '23514';
  END IF;

  IF jsonb_array_length(p_milestones) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'A course milestone plan must contain between 1 and 30 milestones.'
      USING ERRCODE = '23514';
  END IF;

  SELECT course.*
    INTO v_course
  FROM public.mentor_courses AS course
  WHERE course.id = p_course_id
    AND course.mentor_id = v_mentor_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This course is not available to you.'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*) FILTER (WHERE NULLIF(value->>'id', '') IS NOT NULL),
         count(DISTINCT value->>'id')
    INTO v_id_count, v_distinct_id_count
  FROM jsonb_array_elements(p_milestones);

  IF v_id_count <> v_distinct_id_count THEN
    RAISE EXCEPTION 'A milestone cannot appear more than once in the saved plan.'
      USING ERRCODE = '23514';
  END IF;

  FOR v_item IN
    SELECT value, ordinality
    FROM jsonb_array_elements(p_milestones) WITH ORDINALITY
  LOOP
    IF jsonb_typeof(v_item.value) <> 'object'
      OR char_length(btrim(COALESCE(v_item.value->>'title', ''))) NOT BETWEEN 2 AND 160
      OR char_length(btrim(COALESCE(v_item.value->>'description', ''))) NOT BETWEEN 20 AND 4000
      OR char_length(btrim(COALESCE(v_item.value->>'expected_deliverable', ''))) NOT BETWEEN 5 AND 1000
      OR jsonb_typeof(v_item.value->'is_required') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(v_item.value->'requires_evidence') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Each milestone needs a valid title, meaningful instructions, a deliverable, and valid requirement settings.'
        USING ERRCODE = '23514';
    END IF;

    IF NULLIF(v_item.value->>'id', '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.course_milestones AS milestone
        WHERE milestone.id::text = v_item.value->>'id'
          AND milestone.course_id = p_course_id
      ) THEN
      RAISE EXCEPTION 'A milestone in this plan does not belong to your course.'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  DELETE FROM public.course_milestones AS milestone
  WHERE milestone.course_id = p_course_id
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_milestones) AS item(value)
      WHERE item.value->>'id' = milestone.id::text
    );

  UPDATE public.course_milestones
  SET position = position + 1000
  WHERE course_id = p_course_id;

  FOR v_item IN
    SELECT value, ordinality
    FROM jsonb_array_elements(p_milestones) WITH ORDINALITY
  LOOP
    IF NULLIF(v_item.value->>'id', '') IS NULL THEN
      INSERT INTO public.course_milestones (
        course_id, title, description, expected_deliverable,
        position, is_required, requires_evidence
      )
      VALUES (
        p_course_id,
        btrim(v_item.value->>'title'),
        btrim(v_item.value->>'description'),
        btrim(v_item.value->>'expected_deliverable'),
        v_item.ordinality - 1,
        (v_item.value->>'is_required')::boolean,
        (v_item.value->>'requires_evidence')::boolean
      );
    ELSE
      UPDATE public.course_milestones
      SET title = btrim(v_item.value->>'title'),
          description = btrim(v_item.value->>'description'),
          expected_deliverable = btrim(v_item.value->>'expected_deliverable'),
          position = v_item.ordinality - 1,
          is_required = (v_item.value->>'is_required')::boolean,
          requires_evidence = (v_item.value->>'requires_evidence')::boolean
      WHERE id::text = v_item.value->>'id'
        AND course_id = p_course_id;
    END IF;
    v_saved_count := v_saved_count + 1;
  END LOOP;

  INSERT INTO public.enrollment_milestones (
    enrollment_id,
    course_milestone_id,
    title_snapshot,
    description_snapshot,
    expected_deliverable_snapshot,
    position,
    is_required,
    requires_evidence_snapshot
  )
  SELECT
    enrollment.id,
    milestone.id,
    milestone.title,
    milestone.description,
    milestone.expected_deliverable,
    milestone.position,
    milestone.is_required,
    milestone.requires_evidence
  FROM public.course_enrollments AS enrollment
  JOIN public.course_milestones AS milestone
    ON milestone.course_id = enrollment.course_id
  WHERE enrollment.course_id = p_course_id
    AND enrollment.status = 'active'
    AND NOT EXISTS (
      SELECT 1
      FROM public.enrollment_milestones AS existing
      WHERE existing.enrollment_id = enrollment.id
    )
  ORDER BY enrollment.id, milestone.position;

  RETURN v_saved_count;
END;
$$;

REVOKE ALL ON FUNCTION public.save_course_milestones(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_course_milestones(uuid, jsonb)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.start_course_milestone(
  p_enrollment_milestone_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_learner_id uuid := (SELECT auth.uid());
  v_enrollment public.course_enrollments%ROWTYPE;
  v_milestone public.enrollment_milestones%ROWTYPE;
BEGIN
  SELECT milestone.*
    INTO v_milestone
  FROM public.enrollment_milestones AS milestone
  WHERE milestone.id = p_enrollment_milestone_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This course milestone is not available.'
      USING ERRCODE = '42501';
  END IF;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = v_milestone.enrollment_id
    AND enrollment.learner_id = v_learner_id
    AND enrollment.status = 'active'
  FOR UPDATE;

  IF NOT FOUND OR v_learner_id IS NULL THEN
    RAISE EXCEPTION 'Only the enrolled learner can start this milestone.'
      USING ERRCODE = '42501';
  END IF;

  IF v_milestone.status <> 'not_started' THEN
    RAISE EXCEPTION 'Only a not-started milestone can be started.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.enrollment_milestones
  SET status = 'in_progress',
      started_at = now()
  WHERE id = p_enrollment_milestone_id;
END;
$$;

REVOKE ALL ON FUNCTION public.start_course_milestone(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_course_milestone(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_course_milestone(
  p_enrollment_milestone_id uuid,
  p_submission_id uuid,
  p_description text,
  p_evidence_paths text[] DEFAULT '{}'::text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_learner_id uuid := (SELECT auth.uid());
  v_enrollment public.course_enrollments%ROWTYPE;
  v_milestone public.enrollment_milestones%ROWTYPE;
  v_existing public.course_milestone_submissions%ROWTYPE;
  v_attempt integer;
  v_path text;
  v_folder_names text[];
  v_file_count integer;
BEGIN
  IF v_learner_id IS NULL
    OR char_length(btrim(COALESCE(p_description, ''))) NOT BETWEEN 20 AND 4000
    OR p_submission_id IS NULL
    OR COALESCE(cardinality(p_evidence_paths), 0) > 5 THEN
    RAISE EXCEPTION 'Provide a progress description of 20 to 4,000 characters and no more than five evidence files.'
      USING ERRCODE = '23514';
  END IF;

  SELECT milestone.*
    INTO v_milestone
  FROM public.enrollment_milestones AS milestone
  WHERE milestone.id = p_enrollment_milestone_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This course milestone is not available.'
      USING ERRCODE = '42501';
  END IF;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = v_milestone.enrollment_id
    AND enrollment.learner_id = v_learner_id
    AND enrollment.status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You can submit work only for your own active enrolment.'
      USING ERRCODE = '42501';
  END IF;

  SELECT submission.*
    INTO v_existing
  FROM public.course_milestone_submissions AS submission
  WHERE submission.id = p_submission_id
    AND submission.enrollment_milestone_id = p_enrollment_milestone_id
    AND submission.submitted_by = v_learner_id;

  IF FOUND THEN
    RETURN v_existing.id;
  END IF;

  IF v_milestone.status NOT IN ('not_started', 'in_progress', 'changes_requested') THEN
    RAISE EXCEPTION 'This milestone is not currently accepting a submission.'
      USING ERRCODE = '23514';
  END IF;

  IF v_milestone.requires_evidence_snapshot
    AND COALESCE(cardinality(p_evidence_paths), 0) = 0 THEN
    RAISE EXCEPTION 'This milestone requires at least one evidence file.'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(DISTINCT evidence.path)
    INTO v_file_count
  FROM unnest(COALESCE(p_evidence_paths, '{}'::text[])) AS evidence(path);

  IF v_file_count <> COALESCE(cardinality(p_evidence_paths), 0) THEN
    RAISE EXCEPTION 'An evidence file cannot be attached more than once.'
      USING ERRCODE = '23514';
  END IF;

  FOREACH v_path IN ARRAY COALESCE(p_evidence_paths, '{}'::text[])
  LOOP
    v_folder_names := storage.foldername(v_path);
    IF cardinality(v_folder_names) <> 4
      OR v_folder_names[1] <> v_learner_id::text
      OR v_folder_names[2] <> v_enrollment.id::text
      OR v_folder_names[3] <> v_milestone.id::text
      OR v_folder_names[4] <> p_submission_id::text
      OR storage.filename(v_path) !~
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](pdf|jpg|jpeg|png|webp)$'
      OR NOT EXISTS (
        SELECT 1
        FROM storage.objects AS object
        WHERE object.bucket_id = 'course-milestone-evidence'
          AND object.name = v_path
          AND object.metadata->>'mimetype' IN (
            'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
          )
          AND CASE
            WHEN object.metadata->>'size' ~ '^[0-9]+$'
              THEN (object.metadata->>'size')::bigint BETWEEN 1 AND 10485760
            ELSE false
          END
      ) THEN
      RAISE EXCEPTION 'An evidence file is missing, invalid, or does not belong to this submission.'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  SELECT COALESCE(max(submission.attempt_number), 0) + 1
    INTO v_attempt
  FROM public.course_milestone_submissions AS submission
  WHERE submission.enrollment_milestone_id = p_enrollment_milestone_id;

  INSERT INTO public.course_milestone_submissions (
    id,
    enrollment_milestone_id,
    submitted_by,
    attempt_number,
    description,
    evidence_paths
  )
  VALUES (
    p_submission_id,
    p_enrollment_milestone_id,
    v_learner_id,
    v_attempt,
    btrim(p_description),
    COALESCE(p_evidence_paths, '{}'::text[])
  );

  UPDATE public.enrollment_milestones
  SET status = 'submitted',
      started_at = COALESCE(started_at, now()),
      completed_at = NULL
  WHERE id = p_enrollment_milestone_id;

  IF v_enrollment.mentor_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id, notification_type, title, message,
      related_entity_id, event_key, read
    )
    VALUES (
      v_enrollment.mentor_id,
      'course_milestone_submission',
      'Milestone submitted',
      'A learner submitted work for "' || v_milestone.title_snapshot || '".',
      v_enrollment.id,
      'course-milestone-submission:' || p_submission_id::text,
      false
    )
    ON CONFLICT (user_id, event_key) DO NOTHING;
  END IF;

  RETURN p_submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_course_milestone(uuid, uuid, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_course_milestone(uuid, uuid, text, text[])
  TO authenticated;

CREATE OR REPLACE FUNCTION public.review_course_milestone_submission(
  p_submission_id uuid,
  p_decision text,
  p_feedback text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mentor_id uuid := (SELECT auth.uid());
  v_submission public.course_milestone_submissions%ROWTYPE;
  v_milestone public.enrollment_milestones%ROWTYPE;
  v_enrollment public.course_enrollments%ROWTYPE;
  v_latest_submission_id uuid;
  v_feedback text := NULLIF(btrim(p_feedback), '');
BEGIN
  IF v_mentor_id IS NULL
    OR NOT public.is_approved_mentor(v_mentor_id)
    OR (
      p_decision IS DISTINCT FROM 'approved'
      AND p_decision IS DISTINCT FROM 'changes_requested'
    )
    OR char_length(COALESCE(v_feedback, '')) > 4000
    OR (p_decision = 'changes_requested' AND char_length(COALESCE(v_feedback, '')) < 20) THEN
    RAISE EXCEPTION 'Only an approved mentor can review work; revision requests need meaningful feedback.'
      USING ERRCODE = '42501';
  END IF;

  SELECT submission.*
    INTO v_submission
  FROM public.course_milestone_submissions AS submission
  WHERE submission.id = p_submission_id
  FOR UPDATE;

  IF NOT FOUND OR v_submission.status <> 'submitted' THEN
    RAISE EXCEPTION 'This submission is no longer awaiting review.'
      USING ERRCODE = '23514';
  END IF;

  SELECT milestone.*
    INTO v_milestone
  FROM public.enrollment_milestones AS milestone
  WHERE milestone.id = v_submission.enrollment_milestone_id
  FOR UPDATE;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = v_milestone.enrollment_id
    AND enrollment.mentor_id = v_mentor_id
    AND enrollment.status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You can review only milestones from your own active course enrolments.'
      USING ERRCODE = '42501';
  END IF;

  SELECT submission.id
    INTO v_latest_submission_id
  FROM public.course_milestone_submissions AS submission
  WHERE submission.enrollment_milestone_id = v_milestone.id
  ORDER BY submission.attempt_number DESC
  LIMIT 1;

  IF v_latest_submission_id IS DISTINCT FROM p_submission_id
    OR v_milestone.status <> 'submitted' THEN
    RAISE EXCEPTION 'Only the latest submitted attempt can be reviewed.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.course_milestone_submissions
  SET status = p_decision,
      reviewer_id = v_mentor_id,
      reviewed_at = now(),
      mentor_feedback = v_feedback
  WHERE id = p_submission_id;

  UPDATE public.enrollment_milestones
  SET status = p_decision,
      completed_at = CASE WHEN p_decision = 'approved' THEN now() ELSE NULL END
  WHERE id = v_milestone.id;

  IF v_enrollment.learner_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id, notification_type, title, message,
      related_entity_id, event_key, read
    )
    VALUES (
      v_enrollment.learner_id,
      CASE
        WHEN p_decision = 'approved' THEN 'course_milestone_approved'
        ELSE 'course_milestone_changes_requested'
      END,
      CASE
        WHEN p_decision = 'approved' THEN 'Milestone approved'
        ELSE 'Milestone changes requested'
      END,
      CASE
        WHEN p_decision = 'approved'
          THEN 'Your submission for "' || v_milestone.title_snapshot || '" was approved.'
        ELSE 'Your submission for "' || v_milestone.title_snapshot || '" needs revision.'
      END,
      v_enrollment.id,
      'course-milestone-review:' || p_submission_id::text || ':' || p_decision,
      false
    )
    ON CONFLICT (user_id, event_key) DO NOTHING;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.review_course_milestone_submission(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_course_milestone_submission(uuid, text, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.accept_course_enquiry(p_enquiry_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mentor_id uuid := (SELECT auth.uid());
  v_enquiry public.course_enquiries%ROWTYPE;
  v_course public.mentor_courses%ROWTYPE;
  v_learner_name text;
  v_mentor_name text;
  v_enrollment_id uuid;
BEGIN
  IF v_mentor_id IS NULL
    OR NOT public.is_approved_mentor(v_mentor_id)
    OR NOT EXISTS (
      SELECT 1
      FROM public.profiles AS mentor
      WHERE mentor.id = v_mentor_id
        AND mentor.role = 'mentor'
    ) THEN
    RAISE EXCEPTION 'Only an approved mentor can accept a course enquiry.'
      USING ERRCODE = '42501';
  END IF;

  SELECT enquiry.*
    INTO v_enquiry
  FROM public.course_enquiries AS enquiry
  WHERE enquiry.id = p_enquiry_id
    AND enquiry.mentor_id = v_mentor_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This course enquiry is not available to you.'
      USING ERRCODE = '42501';
  END IF;

  IF v_enquiry.status = 'accepted' THEN
    SELECT enrollment.id
      INTO v_enrollment_id
    FROM public.course_enrollments AS enrollment
    WHERE enrollment.source_enquiry_id = v_enquiry.id;

    IF v_enrollment_id IS NULL THEN
      RAISE EXCEPTION 'The accepted enquiry has no linked enrolment.'
        USING ERRCODE = '23514';
    END IF;
    RETURN v_enrollment_id;
  END IF;

  IF v_enquiry.status NOT IN ('new', 'responded')
    OR v_enquiry.course_id IS NULL THEN
    RAISE EXCEPTION 'Only an open enquiry for an existing course can be accepted.'
      USING ERRCODE = '23514';
  END IF;

  SELECT course.*
    INTO v_course
  FROM public.mentor_courses AS course
  WHERE course.id = v_enquiry.course_id
    AND course.mentor_id = v_mentor_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This enquiry is not linked to one of your existing courses.'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(NULLIF(btrim(learner.full_name), ''), 'Learner')
    INTO v_learner_name
  FROM public.profiles AS learner
  WHERE learner.id = v_enquiry.learner_id
    AND learner.role = 'learner';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The enquiry does not belong to an eligible learner.'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(NULLIF(btrim(mentor.full_name), ''), 'Mentor')
    INTO v_mentor_name
  FROM public.profiles AS mentor
  WHERE mentor.id = v_mentor_id
    AND mentor.role = 'mentor';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The approved mentor profile could not be verified.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.course_enrollments AS prior_enrollment
    WHERE prior_enrollment.learner_id = v_enquiry.learner_id
      AND prior_enrollment.course_id = v_course.id
      AND prior_enrollment.ended_at IS NOT NULL
      AND v_enquiry.created_at <= prior_enrollment.ended_at
  ) THEN
    RAISE EXCEPTION 'A new course enquiry must be submitted after the previous enrolment ends.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.course_enrollments (
    learner_id,
    mentor_id,
    course_id,
    source_enquiry_id,
    conversation_id,
    learner_name_snapshot,
    mentor_name_snapshot,
    course_title_snapshot,
    course_description_snapshot,
    course_category_snapshot,
    course_skills_snapshot,
    course_duration_snapshot,
    course_delivery_method_snapshot,
    course_price_amount_snapshot,
    course_pricing_type_snapshot,
    course_currency_snapshot
  )
  VALUES (
    v_enquiry.learner_id,
    v_mentor_id,
    v_course.id,
    v_enquiry.id,
    v_enquiry.conversation_id,
    v_learner_name,
    v_mentor_name,
    v_course.title,
    v_course.description,
    v_course.category,
    v_course.skills,
    v_course.duration,
    v_course.delivery_method,
    v_course.price_amount,
    v_course.pricing_type,
    v_course.currency
  )
  RETURNING id INTO v_enrollment_id;

  INSERT INTO public.enrollment_milestones (
    enrollment_id,
    course_milestone_id,
    title_snapshot,
    description_snapshot,
    expected_deliverable_snapshot,
    position,
    is_required,
    requires_evidence_snapshot
  )
  SELECT
    v_enrollment_id,
    milestone.id,
    milestone.title,
    milestone.description,
    milestone.expected_deliverable,
    milestone.position,
    milestone.is_required,
    milestone.requires_evidence
  FROM public.course_milestones AS milestone
  WHERE milestone.course_id = v_course.id
  ORDER BY milestone.position, milestone.id;

  UPDATE public.course_enquiries
  SET status = 'accepted',
      accepted_at = now(),
      accepted_by = v_mentor_id
  WHERE id = v_enquiry.id;

  INSERT INTO public.notifications (
    user_id,
    notification_type,
    title,
    message,
    related_entity_id,
    event_key,
    read
  )
  VALUES (
    v_enquiry.learner_id,
    'course_enrollment_accepted',
    'Course enrolment accepted',
    'You have been officially enrolled in "' || v_course.title || '".',
    v_enrollment_id,
    'course-enrollment-accepted:' || v_enrollment_id::text,
    false
  )
  ON CONFLICT (user_id, event_key) DO NOTHING;

  RETURN v_enrollment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_course_enquiry(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_course_enquiry(uuid)
  TO authenticated;

CREATE OR REPLACE VIEW public.course_enrollment_progress
WITH (security_invoker = true)
AS
SELECT
  milestone.enrollment_id,
  count(*)::integer AS milestone_count,
  count(*) FILTER (WHERE milestone.is_required)::integer AS required_count,
  count(*) FILTER (
    WHERE milestone.is_required AND milestone.status = 'approved'
  )::integer AS approved_required_count,
  CASE
    WHEN count(*) = 0 THEN 0
    WHEN count(*) FILTER (WHERE milestone.is_required) = 0 THEN 100
    ELSE round(
      100.0 * count(*) FILTER (
        WHERE milestone.is_required AND milestone.status = 'approved'
      ) / count(*) FILTER (WHERE milestone.is_required)
    )::integer
  END AS progress_percent
FROM public.enrollment_milestones AS milestone
GROUP BY milestone.enrollment_id;

REVOKE ALL ON public.course_enrollment_progress FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_enrollment_progress TO authenticated;

COMMIT;

