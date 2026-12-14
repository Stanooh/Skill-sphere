BEGIN;

ALTER TABLE public.course_enquiries
  ADD COLUMN accepted_at timestamptz,
  ADD COLUMN accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.course_enquiries
  DROP CONSTRAINT course_enquiries_status_check,
  ADD CONSTRAINT course_enquiries_status_check
    CHECK (status IN ('new', 'responded', 'closed', 'accepted')),
  ADD CONSTRAINT course_enquiries_accepted_at_check
    CHECK (status <> 'accepted' OR accepted_at IS NOT NULL);

DROP POLICY IF EXISTS "Mentors can respond to their course enquiries"
  ON public.course_enquiries;
CREATE POLICY "Mentors can respond to their course enquiries"
  ON public.course_enquiries
  FOR UPDATE
  TO authenticated
  USING (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
    AND status IN ('new', 'responded')
  )
  WITH CHECK (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
    AND status IN ('responded', 'closed')
  );

CREATE TABLE public.course_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid REFERENCES public.mentor_courses(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  position integer NOT NULL CHECK (position >= 0),
  is_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, position)
);

CREATE INDEX course_milestones_course_position_idx
  ON public.course_milestones (course_id, position)
  WHERE course_id IS NOT NULL;

ALTER TABLE public.course_milestones ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Course owners can view course milestones"
  ON public.course_milestones
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.mentor_courses AS course
      WHERE course.id = course_id
        AND course.mentor_id = (SELECT auth.uid())
        AND public.is_approved_mentor((SELECT auth.uid()))
    )
  );

CREATE POLICY "Approved course owners can create milestones"
  ON public.course_milestones
  FOR INSERT
  TO authenticated
  WITH CHECK (
    course_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.mentor_courses AS course
      WHERE course.id = course_id
        AND course.mentor_id = (SELECT auth.uid())
        AND public.is_approved_mentor((SELECT auth.uid()))
    )
  );

CREATE POLICY "Approved course owners can update milestones"
  ON public.course_milestones
  FOR UPDATE
  TO authenticated
  USING (
    course_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.mentor_courses AS course
      WHERE course.id = course_id
        AND course.mentor_id = (SELECT auth.uid())
        AND public.is_approved_mentor((SELECT auth.uid()))
    )
  )
  WITH CHECK (
    course_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.mentor_courses AS course
      WHERE course.id = course_id
        AND course.mentor_id = (SELECT auth.uid())
        AND public.is_approved_mentor((SELECT auth.uid()))
    )
  );

CREATE POLICY "Approved course owners can delete milestones"
  ON public.course_milestones
  FOR DELETE
  TO authenticated
  USING (
    course_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.mentor_courses AS course
      WHERE course.id = course_id
        AND course.mentor_id = (SELECT auth.uid())
        AND public.is_approved_mentor((SELECT auth.uid()))
    )
  );

REVOKE ALL ON public.course_milestones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_milestones TO authenticated;

CREATE TABLE public.course_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  mentor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  course_id uuid REFERENCES public.mentor_courses(id) ON DELETE SET NULL,
  source_enquiry_id uuid UNIQUE REFERENCES public.course_enquiries(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  learner_name_snapshot text NOT NULL,
  mentor_name_snapshot text NOT NULL,
  course_title_snapshot text NOT NULL,
  course_description_snapshot text NOT NULL,
  course_category_snapshot text NOT NULL,
  course_skills_snapshot text[] NOT NULL,
  course_duration_snapshot text NOT NULL,
  course_delivery_method_snapshot text NOT NULL
    CHECK (course_delivery_method_snapshot IN ('online', 'in_person', 'hybrid')),
  course_price_amount_snapshot numeric(12, 2) NOT NULL,
  course_pricing_type_snapshot text NOT NULL
    CHECK (course_pricing_type_snapshot IN ('fixed', 'hourly')),
  course_currency_snapshot text NOT NULL CHECK (course_currency_snapshot = 'KES'),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'cancelled')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'active' AND ended_at IS NULL)
    OR (status IN ('completed', 'cancelled') AND ended_at IS NOT NULL))
);

CREATE UNIQUE INDEX course_enrollments_one_active_per_course_idx
  ON public.course_enrollments (learner_id, course_id)
  WHERE status = 'active' AND learner_id IS NOT NULL AND course_id IS NOT NULL;
CREATE INDEX course_enrollments_learner_date_idx
  ON public.course_enrollments (learner_id, enrolled_at DESC);
CREATE INDEX course_enrollments_mentor_date_idx
  ON public.course_enrollments (mentor_id, enrolled_at DESC);
CREATE INDEX course_enrollments_course_idx
  ON public.course_enrollments (course_id)
  WHERE course_id IS NOT NULL;
CREATE INDEX course_enrollments_conversation_idx
  ON public.course_enrollments (conversation_id)
  WHERE conversation_id IS NOT NULL;

ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Learners can view their course enrollments"
  ON public.course_enrollments
  FOR SELECT
  TO authenticated
  USING (learner_id = (SELECT auth.uid()));

CREATE POLICY "Approved mentors can view their course enrollments"
  ON public.course_enrollments
  FOR SELECT
  TO authenticated
  USING (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
  );

CREATE POLICY "Admins can view course enrollments"
  ON public.course_enrollments
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.course_enrollments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_enrollments TO authenticated;

CREATE TABLE public.enrollment_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES public.course_enrollments(id) ON DELETE CASCADE,
  course_milestone_id uuid REFERENCES public.course_milestones(id) ON DELETE SET NULL,
  title_snapshot text NOT NULL,
  description_snapshot text NOT NULL DEFAULT '',
  position integer NOT NULL CHECK (position >= 0),
  is_required boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'in_progress', 'completed')),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enrollment_id, position),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);

CREATE INDEX enrollment_milestones_enrollment_position_idx
  ON public.enrollment_milestones (enrollment_id, position);
CREATE INDEX enrollment_milestones_course_milestone_idx
  ON public.enrollment_milestones (course_milestone_id)
  WHERE course_milestone_id IS NOT NULL;

ALTER TABLE public.enrollment_milestones ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enrollment participants can view milestone snapshots"
  ON public.enrollment_milestones
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.course_enrollments AS enrollment
      WHERE enrollment.id = enrollment_id
        AND (
          enrollment.learner_id = (SELECT auth.uid())
          OR (
            enrollment.mentor_id = (SELECT auth.uid())
            AND public.is_approved_mentor((SELECT auth.uid()))
          )
          OR public.is_admin()
        )
    )
  );

REVOKE ALL ON public.enrollment_milestones FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.enrollment_milestones TO authenticated;

CREATE TABLE public.course_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL UNIQUE
    REFERENCES public.course_enrollments(id) ON DELETE RESTRICT,
  learner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  mentor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  mentor_name_snapshot text NOT NULL,
  course_title_snapshot text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  mentor_notes text CHECK (mentor_notes IS NULL OR char_length(mentor_notes) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX course_completions_learner_date_idx
  ON public.course_completions (learner_id, approved_at DESC);
CREATE INDEX course_completions_mentor_date_idx
  ON public.course_completions (mentor_id, approved_at DESC);

ALTER TABLE public.course_completions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Completion participants and admins can view completions"
  ON public.course_completions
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

REVOKE ALL ON public.course_completions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_completions TO authenticated;

CREATE TABLE public.course_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  completion_id uuid NOT NULL UNIQUE
    REFERENCES public.course_completions(id) ON DELETE RESTRICT,
  learner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  mentor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verification_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'revoked')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revocation_reason text CHECK (revocation_reason IS NULL OR char_length(revocation_reason) <= 2000),
  CHECK (
    (status = 'issued' AND revoked_at IS NULL AND revocation_reason IS NULL)
    OR (
      status = 'revoked'
      AND revoked_at IS NOT NULL
      AND NULLIF(btrim(revocation_reason), '') IS NOT NULL
    )
  )
);

CREATE INDEX course_certificates_learner_issued_idx
  ON public.course_certificates (learner_id, issued_at DESC);
CREATE INDEX course_certificates_mentor_issued_idx
  ON public.course_certificates (mentor_id, issued_at DESC);

ALTER TABLE public.course_certificates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Certificate participants and admins can view certificates"
  ON public.course_certificates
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

REVOKE ALL ON public.course_certificates FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_certificates TO authenticated;

CREATE TABLE public.certificate_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id uuid NOT NULL
    REFERENCES public.course_certificates(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('issued', 'revoked', 'reinstated')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX certificate_audit_events_certificate_date_idx
  ON public.certificate_audit_events (certificate_id, created_at DESC);

ALTER TABLE public.certificate_audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view certificate audit events"
  ON public.certificate_audit_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.certificate_audit_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.certificate_audit_events TO authenticated;

CREATE TRIGGER set_course_milestones_updated_at
  BEFORE UPDATE ON public.course_milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.set_course_record_updated_at();

CREATE TRIGGER set_course_enrollments_updated_at
  BEFORE UPDATE ON public.course_enrollments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_course_record_updated_at();

CREATE TRIGGER set_enrollment_milestones_updated_at
  BEFORE UPDATE ON public.enrollment_milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.set_course_record_updated_at();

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

  SELECT COALESCE(
      NULLIF(btrim(learner.full_name), ''),
      'Learner'
    )
    INTO v_learner_name
  FROM public.profiles AS learner
  WHERE learner.id = v_enquiry.learner_id
    AND learner.role = 'learner';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The enquiry does not belong to an eligible learner.'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(
      NULLIF(btrim(mentor.full_name), ''),
      'Mentor'
    )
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
    position,
    is_required
  )
  SELECT
    v_enrollment_id,
    milestone.id,
    milestone.title,
    milestone.description,
    milestone.position,
    milestone.is_required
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

COMMIT;
