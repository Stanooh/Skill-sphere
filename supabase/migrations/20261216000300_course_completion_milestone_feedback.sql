BEGIN;

CREATE TABLE public.course_completion_milestone_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  completion_request_id uuid NOT NULL
    REFERENCES public.course_completion_requests(id) ON DELETE RESTRICT,
  enrollment_milestone_id uuid NOT NULL
    REFERENCES public.enrollment_milestones(id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (completion_request_id, enrollment_milestone_id)
);

CREATE INDEX course_completion_milestone_revisions_milestone_idx
  ON public.course_completion_milestone_revisions (enrollment_milestone_id);

ALTER TABLE public.course_completion_milestone_revisions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Completion participants can view milestone feedback assignments"
  ON public.course_completion_milestone_revisions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.course_completion_requests AS request
      WHERE request.id = completion_request_id
        AND (
          request.learner_id = (SELECT auth.uid())
          OR (
            request.mentor_id = (SELECT auth.uid())
            AND public.is_approved_mentor((SELECT auth.uid()))
          )
          OR public.is_admin()
        )
    )
  );

REVOKE ALL ON public.course_completion_milestone_revisions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_completion_milestone_revisions TO authenticated;

CREATE FUNCTION public.assign_course_completion_milestone_revision(
  p_request_id uuid,
  p_enrollment_milestone_id uuid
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
  v_milestone public.enrollment_milestones%ROWTYPE;
  v_revision_id uuid;
BEGIN
  IF v_mentor_id IS NULL OR NOT public.is_approved_mentor(v_mentor_id) THEN
    RAISE EXCEPTION 'Only an approved mentor can assign completion feedback to a milestone.'
      USING ERRCODE = '42501';
  END IF;

  SELECT request.*
    INTO v_request
  FROM public.course_completion_requests AS request
  WHERE request.id = p_request_id
    AND request.status = 'rejected'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a rejected completion request can be assigned to a milestone.'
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
    RAISE EXCEPTION 'This completion request belongs to a course you do not own.'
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

  IF EXISTS (
    SELECT 1
    FROM public.course_completions AS completion
    WHERE completion.enrollment_id = v_enrollment.id
  ) THEN
    RAISE EXCEPTION 'An approved course completion cannot be reopened for milestone revision.'
      USING ERRCODE = '23514';
  END IF;

  SELECT revision.id
    INTO v_revision_id
  FROM public.course_completion_milestone_revisions AS revision
  WHERE revision.completion_request_id = p_request_id
    AND revision.enrollment_milestone_id = p_enrollment_milestone_id;

  IF FOUND THEN
    RETURN v_revision_id;
  END IF;

  SELECT milestone.*
    INTO v_milestone
  FROM public.enrollment_milestones AS milestone
  WHERE milestone.id = p_enrollment_milestone_id
    AND milestone.enrollment_id = v_enrollment.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected milestone does not belong to this course enrolment.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_milestone.is_required THEN
    RAISE EXCEPTION 'Only required milestones can be returned as a condition of final completion review.'
      USING ERRCODE = '23514';
  END IF;

  IF v_milestone.status = 'submitted' THEN
    RAISE EXCEPTION 'A milestone awaiting mentor review cannot be assigned for revision.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.course_completion_milestone_revisions (
    completion_request_id,
    enrollment_milestone_id,
    assigned_by
  )
  VALUES (
    p_request_id,
    p_enrollment_milestone_id,
    v_mentor_id
  )
  RETURNING id INTO v_revision_id;

  IF v_milestone.status = 'approved' THEN
    UPDATE public.enrollment_milestones
    SET status = 'changes_requested',
        completed_at = NULL
    WHERE id = p_enrollment_milestone_id;
  END IF;

  RETURN v_revision_id;
END;
$$;

ALTER FUNCTION public.assign_course_completion_milestone_revision(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assign_course_completion_milestone_revision(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_course_completion_milestone_revision(uuid, uuid)
  TO authenticated;

DROP FUNCTION public.reject_course_completion(uuid, text);

CREATE FUNCTION public.reject_course_completion(
  p_request_id uuid,
  p_feedback text,
  p_enrollment_milestone_id uuid DEFAULT NULL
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
  v_revision_id uuid;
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

  IF p_enrollment_milestone_id IS NOT NULL THEN
    v_revision_id := public.assign_course_completion_milestone_revision(
      p_request_id,
      p_enrollment_milestone_id
    );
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
    'revision_id', v_revision_id,
    'notification_sent', v_notification_sent
  );
END;
$$;

ALTER FUNCTION public.reject_course_completion(uuid, text, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reject_course_completion(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_course_completion(uuid, text, uuid)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
