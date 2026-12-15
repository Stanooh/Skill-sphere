BEGIN;

DROP FUNCTION public.approve_course_completion(uuid, text);

CREATE FUNCTION public.approve_course_completion(
  p_request_id uuid,
  p_mentor_notes text DEFAULT NULL
)
RETURNS jsonb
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
  v_notification_sent boolean := true;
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
        v_enrollment.learner_id,
        'course_completion_approved',
        'Course completion approved',
        'Your completion request for "' || v_enrollment.course_title_snapshot || '" was approved.',
        p_request_id,
        'course-completion-approved:' || p_request_id::text,
        false
      )
      ON CONFLICT (user_id, event_key) DO NOTHING;
    EXCEPTION
      WHEN OTHERS THEN
        v_notification_sent := false;
        RAISE WARNING 'Completion % was approved, but its learner notification failed: %',
          p_request_id, SQLERRM;
    END;
  END IF;

  RETURN jsonb_build_object(
    'completion_id', v_completion_id,
    'notification_sent', v_notification_sent
  );
END;
$$;

ALTER FUNCTION public.approve_course_completion(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.approve_course_completion(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_course_completion(uuid, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
