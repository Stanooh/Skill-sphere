BEGIN;

CREATE TABLE public.course_completion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL
    REFERENCES public.course_enrollments(id) ON DELETE RESTRICT,
  learner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  course_id uuid REFERENCES public.mentor_courses(id) ON DELETE SET NULL,
  mentor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  mentor_feedback text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    char_length(COALESCE(mentor_feedback, '')) <= 4000
  ),
  CHECK (
    (status = 'pending_review'
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
      AND mentor_feedback IS NULL)
    OR
    (status IN ('approved', 'rejected')
      AND reviewed_by IS NOT NULL
      AND reviewed_at IS NOT NULL)
  ),
  CHECK (
    status <> 'rejected'
    OR char_length(btrim(COALESCE(mentor_feedback, ''))) BETWEEN 20 AND 4000
  )
);

CREATE UNIQUE INDEX course_completion_requests_one_pending_idx
  ON public.course_completion_requests (enrollment_id)
  WHERE status = 'pending_review';
CREATE INDEX course_completion_requests_mentor_queue_idx
  ON public.course_completion_requests (mentor_id, status, requested_at DESC);
CREATE INDEX course_completion_requests_learner_history_idx
  ON public.course_completion_requests (learner_id, requested_at DESC);
CREATE INDEX course_completion_requests_enrollment_history_idx
  ON public.course_completion_requests (enrollment_id, requested_at DESC);

ALTER TABLE public.course_completion_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Completion participants and admins can view completion requests"
  ON public.course_completion_requests
  FOR SELECT
  TO authenticated
  USING (
    learner_id = (SELECT auth.uid())
    OR (
      mentor_id = (SELECT auth.uid())
      AND public.is_approved_mentor((SELECT auth.uid()))
    )
    OR public.is_admin()
  );

REVOKE ALL ON public.course_completion_requests
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_completion_requests TO authenticated;

CREATE TRIGGER set_course_completion_requests_updated_at
  BEFORE UPDATE ON public.course_completion_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_course_record_updated_at();

CREATE OR REPLACE FUNCTION public.get_course_completion_eligibility(
  p_enrollment_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_enrollment public.course_enrollments%ROWTYPE;
  v_required_count integer := 0;
  v_approved_count integer := 0;
  v_optional_count integer := 0;
  v_pending_request public.course_completion_requests%ROWTYPE;
  v_latest_request public.course_completion_requests%ROWTYPE;
  v_completion public.course_completions%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to view course completion status.'
      USING ERRCODE = '42501';
  END IF;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = p_enrollment_id
    AND (
      enrollment.learner_id = v_user_id
      OR (
        enrollment.mentor_id = v_user_id
        AND public.is_approved_mentor(v_user_id)
      )
      OR public.is_admin()
    )
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This course enrolment is not available to you.'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    count(*) FILTER (WHERE milestone.is_required),
    count(*) FILTER (
      WHERE milestone.is_required AND milestone.status = 'approved'
    ),
    count(*) FILTER (WHERE NOT milestone.is_required)
    INTO v_required_count, v_approved_count, v_optional_count
  FROM public.enrollment_milestones AS milestone
  WHERE milestone.enrollment_id = p_enrollment_id;

  SELECT request.*
    INTO v_pending_request
  FROM public.course_completion_requests AS request
  WHERE request.enrollment_id = p_enrollment_id
    AND request.status = 'pending_review'
  ORDER BY request.requested_at DESC
  LIMIT 1;

  SELECT request.*
    INTO v_latest_request
  FROM public.course_completion_requests AS request
  WHERE request.enrollment_id = p_enrollment_id
  ORDER BY request.requested_at DESC
  LIMIT 1;

  SELECT completion.*
    INTO v_completion
  FROM public.course_completions AS completion
  WHERE completion.enrollment_id = p_enrollment_id;

  RETURN jsonb_build_object(
    'enrollment_id', p_enrollment_id,
    'enrollment_status', v_enrollment.status,
    'required_milestone_count', v_required_count,
    'approved_required_milestone_count', v_approved_count,
    'optional_milestone_count', v_optional_count,
    'eligible', (
      v_enrollment.status = 'active'
      AND v_required_count > 0
      AND v_required_count = v_approved_count
    ),
    'has_pending_request', v_pending_request.id IS NOT NULL,
    'pending_request_id', v_pending_request.id,
    'pending_requested_at', v_pending_request.requested_at,
    'completion_approved', v_completion.id IS NOT NULL,
    'approved_at', v_completion.approved_at,
    'latest_request_status', v_latest_request.status,
    'latest_request_id', v_latest_request.id,
    'latest_requested_at', v_latest_request.requested_at,
    'latest_reviewed_at', v_latest_request.reviewed_at,
    'latest_review_feedback', v_latest_request.mentor_feedback
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_course_completion_eligibility(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_course_completion_eligibility(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.request_course_completion(
  p_enrollment_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_learner_id uuid := (SELECT auth.uid());
  v_enrollment public.course_enrollments%ROWTYPE;
  v_required_count integer := 0;
  v_approved_count integer := 0;
  v_pending public.course_completion_requests%ROWTYPE;
  v_request_id uuid;
BEGIN
  IF v_learner_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to request course completion review.'
      USING ERRCODE = '42501';
  END IF;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = p_enrollment_id
    AND enrollment.learner_id = v_learner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the learner assigned to this enrolment can request completion review.'
      USING ERRCODE = '42501';
  END IF;

  IF v_enrollment.status <> 'active' THEN
    RAISE EXCEPTION 'Only an active course enrolment can request completion review.'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.course_completions AS completion
    WHERE completion.enrollment_id = p_enrollment_id
  ) THEN
    RAISE EXCEPTION 'This course completion is already approved.'
      USING ERRCODE = '23514';
  END IF;

  SELECT request.*
    INTO v_pending
  FROM public.course_completion_requests AS request
  WHERE request.enrollment_id = p_enrollment_id
    AND request.status = 'pending_review'
  FOR UPDATE;

  IF FOUND THEN
    RETURN v_pending.id;
  END IF;

  SELECT
    count(*) FILTER (WHERE milestone.is_required),
    count(*) FILTER (
      WHERE milestone.is_required AND milestone.status = 'approved'
    )
    INTO v_required_count, v_approved_count
  FROM public.enrollment_milestones AS milestone
  WHERE milestone.enrollment_id = p_enrollment_id;

  IF v_required_count = 0 THEN
    RAISE EXCEPTION 'The mentor must configure at least one required milestone before final review can be requested.'
      USING ERRCODE = '23514';
  END IF;

  IF v_required_count <> v_approved_count THEN
    RAISE EXCEPTION 'All required milestones must be approved before final completion review can be requested.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.course_completion_requests (
    enrollment_id,
    learner_id,
    course_id,
    mentor_id,
    status
  )
  VALUES (
    p_enrollment_id,
    v_enrollment.learner_id,
    v_enrollment.course_id,
    v_enrollment.mentor_id,
    'pending_review'
  )
  RETURNING id INTO v_request_id;

  IF v_enrollment.mentor_id IS NOT NULL THEN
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
      v_enrollment.mentor_id,
      'course_completion_request',
      'Course completion review requested',
      'A learner requested final review for "' || v_enrollment.course_title_snapshot || '".',
      v_request_id,
      'course-completion-request:' || v_request_id::text,
      false
    )
    ON CONFLICT (user_id, event_key) DO NOTHING;
  END IF;

  RETURN v_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_course_completion(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_course_completion(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_course_completion(
  p_request_id uuid,
  p_mentor_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mentor_id uuid := (SELECT auth.uid());
  v_request public.course_completion_requests%ROWTYPE;
  v_enrollment public.course_enrollments%ROWTYPE;
  v_required_count integer := 0;
  v_approved_count integer := 0;
  v_completion_id uuid;
  v_notes text := NULLIF(btrim(p_mentor_notes), '');
BEGIN
  IF v_mentor_id IS NULL
    OR NOT public.is_approved_mentor(v_mentor_id)
    OR char_length(COALESCE(v_notes, '')) > 4000 THEN
    RAISE EXCEPTION 'Only an approved mentor can approve course completion.'
      USING ERRCODE = '42501';
  END IF;

  SELECT request.*
    INTO v_request
  FROM public.course_completion_requests AS request
  WHERE request.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_request.status <> 'pending_review' THEN
    RAISE EXCEPTION 'This completion request is no longer awaiting review.'
      USING ERRCODE = '23514';
  END IF;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = v_request.enrollment_id
    AND enrollment.mentor_id = v_mentor_id
    AND enrollment.status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You can approve completion only for your own active course enrolments.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.mentor_courses AS course
    WHERE course.id = v_enrollment.course_id
      AND course.mentor_id = v_mentor_id
  ) THEN
    RAISE EXCEPTION 'This completion request belongs to a course you do not own.'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    count(*) FILTER (WHERE milestone.is_required),
    count(*) FILTER (
      WHERE milestone.is_required AND milestone.status = 'approved'
    )
    INTO v_required_count, v_approved_count
  FROM public.enrollment_milestones AS milestone
  WHERE milestone.enrollment_id = v_enrollment.id;

  IF v_required_count = 0
    OR v_required_count <> v_approved_count THEN
    RAISE EXCEPTION 'The learner is not eligible for course completion approval.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.course_completions (
    enrollment_id,
    learner_id,
    mentor_id,
    approved_by,
    mentor_name_snapshot,
    course_title_snapshot,
    approved_at,
    mentor_notes
  )
  VALUES (
    v_enrollment.id,
    v_enrollment.learner_id,
    v_enrollment.mentor_id,
    v_mentor_id,
    v_enrollment.mentor_name_snapshot,
    v_enrollment.course_title_snapshot,
    now(),
    v_notes
  )
  ON CONFLICT (enrollment_id) DO NOTHING
  RETURNING id INTO v_completion_id;

  IF v_completion_id IS NULL THEN
    RAISE EXCEPTION 'This enrolment already has an approved course completion.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.course_completion_requests
  SET status = 'approved',
      reviewed_by = v_mentor_id,
      reviewed_at = now(),
      mentor_feedback = v_notes
  WHERE id = p_request_id;

  UPDATE public.course_enrollments
  SET status = 'completed',
      ended_at = now()
  WHERE id = v_enrollment.id;

  IF v_enrollment.learner_id IS NOT NULL THEN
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
      v_enrollment.learner_id,
      'course_completion_approved',
      'Course completion approved',
      'Your completion request for "' || v_enrollment.course_title_snapshot || '" was approved.',
      v_request_id,
      'course-completion-approved:' || v_request_id::text,
      false
    )
    ON CONFLICT (user_id, event_key) DO NOTHING;
  END IF;

  RETURN v_completion_id;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_course_completion(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_course_completion(uuid, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_course_completion(
  p_request_id uuid,
  p_feedback text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mentor_id uuid := (SELECT auth.uid());
  v_request public.course_completion_requests%ROWTYPE;
  v_enrollment public.course_enrollments%ROWTYPE;
  v_feedback text := NULLIF(btrim(p_feedback), '');
BEGIN
  IF v_mentor_id IS NULL
    OR NOT public.is_approved_mentor(v_mentor_id)
    OR char_length(COALESCE(v_feedback, '')) NOT BETWEEN 20 AND 4000 THEN
    RAISE EXCEPTION 'Only an approved mentor can reject completion; meaningful feedback is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT request.*
    INTO v_request
  FROM public.course_completion_requests AS request
  WHERE request.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_request.status <> 'pending_review' THEN
    RAISE EXCEPTION 'This completion request is no longer awaiting review.'
      USING ERRCODE = '23514';
  END IF;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = v_request.enrollment_id
    AND enrollment.mentor_id = v_mentor_id
    AND enrollment.status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You can reject completion only for your own active course enrolments.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.mentor_courses AS course
    WHERE course.id = v_enrollment.course_id
      AND course.mentor_id = v_mentor_id
  ) THEN
    RAISE EXCEPTION 'This completion request belongs to a course you do not own.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.course_completion_requests
  SET status = 'rejected',
      reviewed_by = v_mentor_id,
      reviewed_at = now(),
      mentor_feedback = v_feedback
  WHERE id = p_request_id;

  IF v_enrollment.learner_id IS NOT NULL THEN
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
      v_enrollment.learner_id,
      'course_completion_rejected',
      'Course completion review rejected',
      'Your completion request for "' || v_enrollment.course_title_snapshot || '" needs attention.',
      v_request_id,
      'course-completion-rejected:' || v_request_id::text,
      false
    )
    ON CONFLICT (user_id, event_key) DO NOTHING;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.reject_course_completion(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_course_completion(uuid, text)
  TO authenticated;

COMMIT;
