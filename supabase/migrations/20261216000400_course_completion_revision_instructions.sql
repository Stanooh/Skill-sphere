BEGIN;

ALTER TABLE public.course_completion_milestone_revisions
  ADD COLUMN revision_instructions text;

ALTER TABLE public.course_completion_milestone_revisions
  ADD CONSTRAINT course_completion_milestone_revisions_instructions_check
  CHECK (
    revision_instructions IS NULL
    OR char_length(btrim(revision_instructions)) BETWEEN 20 AND 4000
  );

CREATE OR REPLACE FUNCTION public.reject_course_completion(
  p_request_id uuid,
  p_feedback text,
  p_revisions jsonb DEFAULT NULL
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
  v_revision record;
  v_milestone public.enrollment_milestones%ROWTYPE;
  v_revision_count integer := 0;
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

  IF p_revisions IS NOT NULL
    AND jsonb_typeof(p_revisions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Milestone revisions must be provided as an array.'
      USING ERRCODE = '22023';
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

  IF NOT FOUND
    OR v_request.mentor_id IS DISTINCT FROM v_mentor_id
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

  IF p_revisions IS NOT NULL THEN
    FOR v_revision IN
      SELECT value
      FROM jsonb_array_elements(p_revisions)
    LOOP
      IF jsonb_typeof(v_revision.value) IS DISTINCT FROM 'object'
        OR char_length(btrim(COALESCE(v_revision.value->>'instructions', ''))) NOT BETWEEN 20 AND 4000
        OR NULLIF(v_revision.value->>'milestone_id', '') IS NULL THEN
        RAISE EXCEPTION 'Each milestone revision needs a milestone and instructions of 20 to 4,000 characters.'
          USING ERRCODE = '22023';
      END IF;

      SELECT milestone.*
        INTO v_milestone
      FROM public.enrollment_milestones AS milestone
      WHERE milestone.id = (v_revision.value->>'milestone_id')::uuid
        AND milestone.enrollment_id = v_enrollment.id
        AND milestone.is_required
      FOR UPDATE;

      IF NOT FOUND OR v_milestone.status = 'submitted' THEN
        RAISE EXCEPTION 'Only required milestones in this enrolment that are not awaiting review can be returned for revision.'
          USING ERRCODE = '23514';
      END IF;

      INSERT INTO public.course_completion_milestone_revisions (
        completion_request_id,
        enrollment_milestone_id,
        assigned_by,
        revision_instructions
      )
      VALUES (
        p_request_id,
        v_milestone.id,
        v_mentor_id,
        btrim(v_revision.value->>'instructions')
      )
      ON CONFLICT (completion_request_id, enrollment_milestone_id)
      DO UPDATE SET
        revision_instructions = EXCLUDED.revision_instructions,
        assigned_by = EXCLUDED.assigned_by,
        assigned_at = now();

      UPDATE public.enrollment_milestones
      SET status = 'changes_requested',
          completed_at = NULL
      WHERE id = v_milestone.id
        AND status <> 'submitted';

      v_revision_count := v_revision_count + 1;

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
          'course_milestone_changes_requested',
          'Milestone revision requested',
          'Your mentor requested revision of "' || v_milestone.title_snapshot || '" after reviewing your final course completion.',
          v_milestone.id,
          'completion-milestone-revision:' || p_request_id::text || ':' || v_milestone.id::text,
          false
        )
        ON CONFLICT (user_id, event_key) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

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
        CASE
          WHEN v_revision_count > 0
            THEN 'Your completion request was rejected and ' || v_revision_count::text ||
                 ' milestone(s) require revision.'
          ELSE 'Your completion request was rejected. Please review the mentor feedback.'
        END,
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
    'revision_count', v_revision_count,
    'notification_sent', v_notification_sent
  );
END;
$$;

ALTER FUNCTION public.reject_course_completion(uuid, text, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reject_course_completion(uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_course_completion(uuid, text, jsonb)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
