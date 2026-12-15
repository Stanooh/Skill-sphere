BEGIN;

DROP FUNCTION public.reject_course_completion(uuid, text);

CREATE FUNCTION public.reject_course_completion(
  p_request_id uuid,
  p_feedback text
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
  v_feedback text := NULLIF(btrim(p_feedback), '');
  v_notification_sent boolean := true;
BEGIN
  IF v_mentor_id IS NULL OR NOT public.is_approved_mentor(v_mentor_id) THEN
    RAISE EXCEPTION 'Only an approved mentor can reject course completion.'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(COALESCE(v_feedback, '')) NOT BETWEEN 20 AND 4000 THEN
    RAISE EXCEPTION 'Rejection feedback must be between 20 and 4,000 characters.'
      USING ERRCODE = '23514';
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

  IF v_request.mentor_id IS DISTINCT FROM v_mentor_id
    OR v_request.course_id IS DISTINCT FROM v_enrollment.course_id
    OR NOT EXISTS (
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
        'course_completion_rejected',
        'Course completion review rejected',
        'Your completion request for "' || v_enrollment.course_title_snapshot || '" needs attention.',
        p_request_id,
        'course-completion-rejected:' || p_request_id::text,
        false
      )
      ON CONFLICT (user_id, event_key) DO NOTHING;
    EXCEPTION
      WHEN OTHERS THEN
        v_notification_sent := false;
        RAISE WARNING 'Completion request % was rejected, but its learner notification failed: %',
          p_request_id, SQLERRM;
    END;
  END IF;

  RETURN jsonb_build_object(
    'request_id', p_request_id,
    'status', 'rejected',
    'notification_sent', v_notification_sent
  );
END;
$$;

ALTER FUNCTION public.reject_course_completion(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reject_course_completion(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_course_completion(uuid, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
