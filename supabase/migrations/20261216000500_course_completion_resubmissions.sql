BEGIN;

ALTER TABLE public.course_completion_requests
  ADD COLUMN learner_response text,
  ADD COLUMN resubmits_request_id uuid
    REFERENCES public.course_completion_requests(id) ON DELETE RESTRICT,
  ADD CONSTRAINT course_completion_requests_learner_response_check
    CHECK (
      learner_response IS NULL
      OR char_length(btrim(learner_response)) BETWEEN 20 AND 4000
    ),
  ADD CONSTRAINT course_completion_requests_resubmission_response_check
    CHECK (
      resubmits_request_id IS NULL
      OR learner_response IS NOT NULL
    );

CREATE UNIQUE INDEX course_completion_requests_one_resubmission_idx
  ON public.course_completion_requests (resubmits_request_id)
  WHERE resubmits_request_id IS NOT NULL;

CREATE FUNCTION public.resubmit_course_completion(
  p_previous_request_id uuid,
  p_learner_response text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_learner_id uuid := (SELECT auth.uid());
  v_previous public.course_completion_requests%ROWTYPE;
  v_enrollment public.course_enrollments%ROWTYPE;
  v_pending public.course_completion_requests%ROWTYPE;
  v_latest_request_id uuid;
  v_eligibility jsonb;
  v_response text := NULLIF(btrim(p_learner_response), '');
  v_request_id uuid;
  v_requested_at timestamptz;
  v_notification_sent boolean := false;
BEGIN
  IF v_learner_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to resubmit course completion for review.'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(COALESCE(v_response, '')) NOT BETWEEN 20 AND 4000 THEN
    RAISE EXCEPTION 'Explain how you addressed the mentor feedback in 20 to 4,000 characters.'
      USING ERRCODE = '23514';
  END IF;

  SELECT request.*
    INTO v_previous
  FROM public.course_completion_requests AS request
  WHERE request.id = p_previous_request_id
    AND request.learner_id = v_learner_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This completion request is not available to you.'
      USING ERRCODE = '42501';
  END IF;

  IF v_previous.status <> 'rejected' THEN
    RAISE EXCEPTION 'Only a rejected completion request can be resubmitted.'
      USING ERRCODE = '23514';
  END IF;

  SELECT enrollment.*
    INTO v_enrollment
  FROM public.course_enrollments AS enrollment
  WHERE enrollment.id = v_previous.enrollment_id
    AND enrollment.learner_id = v_learner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This course enrolment is not available to you.'
      USING ERRCODE = '42501';
  END IF;

  SELECT request.*
    INTO v_previous
  FROM public.course_completion_requests AS request
  WHERE request.id = p_previous_request_id
    AND request.enrollment_id = v_enrollment.id
    AND request.learner_id = v_learner_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This completion request is not available to you.'
      USING ERRCODE = '42501';
  END IF;

  IF v_previous.status <> 'rejected' THEN
    RAISE EXCEPTION 'Only a rejected completion request can be resubmitted.'
      USING ERRCODE = '23514';
  END IF;

  IF v_enrollment.status <> 'active' THEN
    RAISE EXCEPTION 'Only an active course enrolment can be resubmitted for completion review.'
      USING ERRCODE = '23514';
  END IF;

  IF v_enrollment.mentor_id IS NULL
    OR v_previous.mentor_id IS DISTINCT FROM v_enrollment.mentor_id
    OR v_previous.course_id IS DISTINCT FROM v_enrollment.course_id
    OR public.is_approved_mentor(v_enrollment.mentor_id) IS NOT TRUE
    OR NOT EXISTS (
      SELECT 1
      FROM public.mentor_courses AS course
      WHERE course.id = v_enrollment.course_id
        AND course.mentor_id = v_enrollment.mentor_id
    ) THEN
    RAISE EXCEPTION 'The original completion review no longer has a valid course mentor.'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.course_completions AS completion
    WHERE completion.enrollment_id = v_enrollment.id
  ) THEN
    RAISE EXCEPTION 'This course completion is already approved.'
      USING ERRCODE = '23514';
  END IF;

  SELECT request.*
    INTO v_pending
  FROM public.course_completion_requests AS request
  WHERE request.enrollment_id = v_enrollment.id
    AND request.status = 'pending_review';

  IF FOUND THEN
    IF v_pending.resubmits_request_id IS DISTINCT FROM v_previous.id
      OR v_pending.learner_response IS DISTINCT FROM v_response THEN
      RAISE EXCEPTION 'A completion review is already awaiting mentor review.'
        USING ERRCODE = '23514';
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.notifications AS notification
      WHERE notification.user_id = v_enrollment.mentor_id
        AND notification.event_key = 'course-completion-resubmitted:' || v_pending.id::text
    )
      INTO v_notification_sent;

    RETURN jsonb_build_object(
      'request_id', v_pending.id,
      'status', v_pending.status,
      'requested_at', v_pending.requested_at,
      'notification_sent', v_notification_sent
    );
  END IF;

  SELECT request.id
    INTO v_latest_request_id
  FROM public.course_completion_requests AS request
  WHERE request.enrollment_id = v_enrollment.id
  ORDER BY request.requested_at DESC, request.created_at DESC, request.id DESC
  LIMIT 1;

  IF v_latest_request_id IS DISTINCT FROM v_previous.id THEN
    RAISE EXCEPTION 'Only the latest rejected completion request can be resubmitted.'
      USING ERRCODE = '23514';
  END IF;

  v_eligibility := public.get_course_completion_eligibility(v_enrollment.id);
  IF v_eligibility->>'eligible' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'All required milestones must be approved before final completion can be resubmitted.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.course_completion_requests (
    enrollment_id,
    learner_id,
    course_id,
    mentor_id,
    status,
    learner_response,
    resubmits_request_id
  )
  VALUES (
    v_enrollment.id,
    v_learner_id,
    v_enrollment.course_id,
    v_enrollment.mentor_id,
    'pending_review',
    v_response,
    v_previous.id
  )
  RETURNING id, requested_at INTO v_request_id, v_requested_at;

  BEGIN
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
      'Course completion review resubmitted',
      'A learner resubmitted final completion review for "' || v_enrollment.course_title_snapshot || '".',
      v_request_id,
      'course-completion-resubmitted:' || v_request_id::text,
      false
    )
    ON CONFLICT (user_id, event_key) DO NOTHING;

    SELECT EXISTS (
      SELECT 1
      FROM public.notifications AS notification
      WHERE notification.user_id = v_enrollment.mentor_id
        AND notification.event_key = 'course-completion-resubmitted:' || v_request_id::text
    )
      INTO v_notification_sent;
  EXCEPTION
    WHEN OTHERS THEN
      v_notification_sent := false;
      RAISE WARNING 'Completion resubmission % was recorded, but its mentor notification failed: %',
        v_request_id, SQLERRM;
  END;

  RETURN jsonb_build_object(
    'request_id', v_request_id,
    'status', 'pending_review',
    'requested_at', v_requested_at,
    'notification_sent', v_notification_sent
  );
END;
$$;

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
  v_latest public.course_completion_requests%ROWTYPE;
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

  SELECT request.*
    INTO v_latest
  FROM public.course_completion_requests AS request
  WHERE request.enrollment_id = p_enrollment_id
  ORDER BY request.requested_at DESC, request.created_at DESC, request.id DESC
  LIMIT 1;

  IF FOUND AND v_latest.status = 'rejected' THEN
    RAISE EXCEPTION 'This completion request was rejected. Resubmit with a response to your mentor feedback.'
      USING ERRCODE = '23514';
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

ALTER FUNCTION public.request_course_completion(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.request_course_completion(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_course_completion(uuid)
  TO authenticated;

ALTER FUNCTION public.resubmit_course_completion(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resubmit_course_completion(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resubmit_course_completion(uuid, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
