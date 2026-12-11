BEGIN;

CREATE TABLE public.mentor_interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.mentor_applications(id) ON DELETE CASCADE,
  scheduled_at timestamptz NOT NULL,
  duration_minutes smallint NOT NULL DEFAULT 45 CHECK (duration_minutes BETWEEN 15 AND 120),
  timezone text NOT NULL,
  meeting_url text NOT NULL CHECK (
    meeting_url ~* '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}/?$'
  ),
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX mentor_interviews_one_scheduled_per_application
  ON public.mentor_interviews (application_id)
  WHERE status = 'scheduled';
CREATE INDEX mentor_interviews_application_history
  ON public.mentor_interviews (application_id, created_at DESC);

CREATE TABLE public.mentor_interview_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id uuid NOT NULL UNIQUE REFERENCES public.mentor_interviews(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('pass', 'fail')),
  competency_score smallint NOT NULL CHECK (competency_score BETWEEN 1 AND 5),
  communication_score smallint NOT NULL CHECK (communication_score BETWEEN 1 AND 5),
  internal_notes text NOT NULL CHECK (char_length(btrim(internal_notes)) BETWEEN 10 AND 4000),
  applicant_feedback text,
  recorded_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    decision <> 'fail'
    OR char_length(btrim(coalesce(applicant_feedback, ''))) BETWEEN 10 AND 1000
  )
);

CREATE TABLE public.mentor_interview_schedule_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id uuid NOT NULL REFERENCES public.mentor_interviews(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('scheduled', 'rescheduled', 'cancelled', 'completed')),
  previous_scheduled_at timestamptz,
  scheduled_at timestamptz,
  previous_meeting_url text,
  meeting_url text,
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.mentor_interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mentor_interview_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mentor_interview_schedule_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.mentor_interviews,
  public.mentor_interview_assessments,
  public.mentor_interview_schedule_history
FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, application_id, scheduled_at, duration_minutes, timezone, meeting_url, status, created_at, updated_at
) ON TABLE public.mentor_interviews TO authenticated;

CREATE POLICY mentor_interviews_admin_read ON public.mentor_interviews
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY mentor_interviews_applicant_read ON public.mentor_interviews
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.mentor_applications application
      WHERE application.id = application_id AND application.user_id = (SELECT auth.uid())
    )
  );
CREATE POLICY mentor_interview_assessments_admin_read ON public.mentor_interview_assessments
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY mentor_interview_schedule_history_admin_read ON public.mentor_interview_schedule_history
  FOR SELECT TO authenticated USING (public.is_admin());

CREATE FUNCTION public.record_mentor_interview_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  action_name text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    action_name := 'scheduled';
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'cancelled' THEN
    action_name := 'cancelled';
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'completed' THEN
    action_name := 'completed';
  ELSIF ROW(NEW.scheduled_at, NEW.duration_minutes, NEW.timezone, NEW.meeting_url)
    IS DISTINCT FROM ROW(OLD.scheduled_at, OLD.duration_minutes, OLD.timezone, OLD.meeting_url) THEN
    action_name := 'rescheduled';
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.mentor_interview_schedule_history (
    interview_id, action, previous_scheduled_at, scheduled_at,
    previous_meeting_url, meeting_url, changed_by
  )
  VALUES (
    NEW.id, action_name,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.scheduled_at END,
    NEW.scheduled_at,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.meeting_url END,
    NEW.meeting_url,
    auth.uid()
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.record_mentor_interview_history() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER mentor_interview_schedule_history
AFTER INSERT OR UPDATE ON public.mentor_interviews
FOR EACH ROW EXECUTE FUNCTION public.record_mentor_interview_history();

CREATE FUNCTION public.notify_mentor_interview_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  applicant_id uuid;
  event_version text;
  notification_title text;
  notification_message text;
  event_name text;
BEGIN
  IF TG_OP = 'UPDATE'
    AND ROW(NEW.scheduled_at, NEW.duration_minutes, NEW.timezone, NEW.meeting_url, NEW.status)
      IS NOT DISTINCT FROM ROW(OLD.scheduled_at, OLD.duration_minutes, OLD.timezone, OLD.meeting_url, OLD.status) THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' THEN
    RETURN NEW;
  ELSIF NEW.status = 'cancelled' THEN
    event_name := 'cancelled';
    notification_title := 'Mentor interview cancelled';
    notification_message := 'Your mentor interview has been cancelled. You will be notified if a new time is arranged.';
  ELSIF TG_OP = 'INSERT' THEN
    event_name := 'scheduled';
    notification_title := 'Mentor interview scheduled';
    notification_message := 'An administrator scheduled your mentor interview. Review the interview details in your application status.';
  ELSE
    event_name := 'rescheduled';
    notification_title := 'Mentor interview updated';
    notification_message := 'Your mentor interview details have changed. Review the updated time and meeting link in your application status.';
  END IF;

  SELECT application.user_id
  INTO applicant_id
  FROM public.mentor_applications application
  WHERE application.id = NEW.application_id;

  IF applicant_id IS NULL THEN
    RETURN NEW;
  END IF;

  event_version := pg_catalog.to_char(NEW.updated_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS');
  INSERT INTO public.notifications (
    user_id, notification_type, title, message, related_application_id, related_entity_id, event_key, read
  )
  VALUES (
    applicant_id, 'mentor_interview', notification_title, notification_message,
    NEW.application_id, NEW.id, 'mentor_interview:' || NEW.id::text || ':' || event_name || ':' || event_version, false
  )
  ON CONFLICT (user_id, event_key) DO NOTHING;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_mentor_interview_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER mentor_interview_notification
AFTER INSERT OR UPDATE OF scheduled_at, duration_minutes, timezone, meeting_url, status
ON public.mentor_interviews
FOR EACH ROW EXECUTE FUNCTION public.notify_mentor_interview_change();

CREATE FUNCTION public.cancel_terminal_mentor_interviews()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IN ('rejected', 'suspended') AND NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.mentor_interviews
    SET status = 'cancelled',
        updated_by = coalesce(auth.uid(), NEW.reviewed_by, updated_by),
        updated_at = now()
    WHERE application_id = NEW.id AND status = 'scheduled';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_terminal_mentor_interviews() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER cancel_terminal_mentor_interviews
AFTER UPDATE OF status ON public.mentor_applications
FOR EACH ROW EXECUTE FUNCTION public.cancel_terminal_mentor_interviews();

CREATE FUNCTION public.require_passed_mentor_interview()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.competency_verified AND NOT EXISTS (
    SELECT 1
    FROM public.mentor_interviews interview
    JOIN public.mentor_interview_assessments assessment
      ON assessment.interview_id = interview.id
    WHERE interview.application_id = NEW.id
      AND interview.status = 'completed'
      AND assessment.decision = 'pass'
  ) THEN
    RAISE EXCEPTION 'A passed interview assessment is required to verify mentor competency.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.require_passed_mentor_interview() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_passed_mentor_interview
BEFORE INSERT OR UPDATE OF competency_verified ON public.mentor_applications
FOR EACH ROW EXECUTE FUNCTION public.require_passed_mentor_interview();

CREATE FUNCTION public.admin_list_mentor_interviews()
RETURNS TABLE (
  id uuid,
  application_id uuid,
  user_id uuid,
  applicant_name text,
  applicant_email text,
  scheduled_at timestamptz,
  duration_minutes smallint,
  timezone text,
  meeting_url text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  assessment_decision text,
  competency_score smallint,
  communication_score smallint,
  internal_notes text,
  applicant_feedback text,
  assessed_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT interview.id, interview.application_id, application.user_id,
    coalesce(nullif(btrim(profile.full_name), ''), 'Unknown'),
    coalesce(profile.email, ''),
    interview.scheduled_at, interview.duration_minutes, interview.timezone,
    interview.meeting_url, interview.status, interview.created_at, interview.updated_at,
    assessment.decision, assessment.competency_score, assessment.communication_score,
    assessment.internal_notes, assessment.applicant_feedback, assessment.created_at
  FROM public.mentor_interviews interview
  JOIN public.mentor_applications application ON application.id = interview.application_id
  LEFT JOIN public.profiles profile ON profile.id = application.user_id
  LEFT JOIN public.mentor_interview_assessments assessment ON assessment.interview_id = interview.id
  ORDER BY interview.scheduled_at DESC, interview.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_mentor_interviews() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_mentor_interviews() TO authenticated;

CREATE FUNCTION public.admin_schedule_mentor_interview(
  p_application_id uuid,
  p_scheduled_at timestamptz,
  p_duration_minutes integer,
  p_timezone text,
  p_meeting_url text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id uuid := auth.uid();
  interview_id uuid;
  application_status text;
BEGIN
  IF actor_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  IF p_scheduled_at IS NULL OR p_scheduled_at <= now()
    OR p_duration_minutes IS NULL OR p_duration_minutes NOT BETWEEN 15 AND 120
    OR p_timezone IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_timezone_names zone WHERE zone.name = p_timezone
    )
    OR p_meeting_url IS NULL OR p_meeting_url !~* '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}/?$' THEN
    RAISE EXCEPTION 'Enter a future time, valid timezone, duration, and Google Meet link.' USING ERRCODE = '22023';
  END IF;
  SELECT application.status
  INTO application_status
  FROM public.mentor_applications application
  WHERE application.id = p_application_id
    AND application.submitted_at IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND OR application_status NOT IN ('pending_verification', 'verification_failed', 'pending_admin_approval') THEN
    RAISE EXCEPTION 'This application is not eligible for an interview.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.mentor_interviews interview
    WHERE interview.application_id = p_application_id AND interview.status = 'scheduled'
  ) THEN
    RAISE EXCEPTION 'An interview is already scheduled. Reschedule the existing interview instead.' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.mentor_interviews (
    application_id, scheduled_at, duration_minutes, timezone, meeting_url, created_by, updated_by
  )
  VALUES (
    p_application_id, p_scheduled_at, p_duration_minutes, p_timezone, p_meeting_url, actor_id, actor_id
  )
  RETURNING id INTO interview_id;
  RETURN interview_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_schedule_mentor_interview(uuid, timestamptz, integer, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_schedule_mentor_interview(uuid, timestamptz, integer, text, text)
  TO authenticated;

CREATE FUNCTION public.admin_reschedule_mentor_interview(
  p_interview_id uuid,
  p_scheduled_at timestamptz,
  p_duration_minutes integer,
  p_timezone text,
  p_meeting_url text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id uuid := auth.uid();
BEGIN
  IF actor_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  IF p_scheduled_at IS NULL OR p_scheduled_at <= now()
    OR p_duration_minutes IS NULL OR p_duration_minutes NOT BETWEEN 15 AND 120
    OR p_timezone IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_timezone_names zone WHERE zone.name = p_timezone
    )
    OR p_meeting_url IS NULL OR p_meeting_url !~* '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}/?$' THEN
    RAISE EXCEPTION 'Enter a future time, valid timezone, duration, and Google Meet link.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.mentor_interviews interview
  SET scheduled_at = p_scheduled_at,
      duration_minutes = p_duration_minutes,
      timezone = p_timezone,
      meeting_url = p_meeting_url,
      updated_by = actor_id,
      updated_at = now()
  FROM public.mentor_applications application
  WHERE interview.id = p_interview_id
    AND interview.status = 'scheduled'
    AND application.id = interview.application_id
    AND application.submitted_at IS NOT NULL
    AND application.status IN ('pending_verification', 'verification_failed', 'pending_admin_approval');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This interview is no longer available to reschedule.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reschedule_mentor_interview(uuid, timestamptz, integer, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reschedule_mentor_interview(uuid, timestamptz, integer, text, text)
  TO authenticated;

CREATE FUNCTION public.admin_cancel_mentor_interview(p_interview_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.mentor_interviews
  SET status = 'cancelled', updated_by = auth.uid(), updated_at = now()
  WHERE id = p_interview_id AND status = 'scheduled';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This interview is no longer available to cancel.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_cancel_mentor_interview(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_mentor_interview(uuid) TO authenticated;

CREATE FUNCTION public.admin_submit_mentor_interview_assessment(
  p_interview_id uuid,
  p_decision text,
  p_competency_score integer,
  p_communication_score integer,
  p_internal_notes text,
  p_applicant_feedback text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id uuid := auth.uid();
  application_id uuid;
  application_status text;
  decision text := lower(btrim(coalesce(p_decision, '')));
  notes text := btrim(coalesce(p_internal_notes, ''));
  applicant_feedback text := nullif(btrim(coalesce(p_applicant_feedback, '')), '');
BEGIN
  IF actor_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  IF decision NOT IN ('pass', 'fail')
    OR p_competency_score IS NULL OR p_competency_score NOT BETWEEN 1 AND 5
    OR p_communication_score IS NULL OR p_communication_score NOT BETWEEN 1 AND 5
    OR char_length(notes) NOT BETWEEN 10 AND 4000
    OR (decision = 'fail' AND char_length(coalesce(applicant_feedback, '')) NOT BETWEEN 10 AND 1000) THEN
    RAISE EXCEPTION 'Complete the interview scores, decision, and required feedback.' USING ERRCODE = '22023';
  END IF;

  SELECT interview.application_id, application.status
  INTO application_id, application_status
  FROM public.mentor_interviews interview
  JOIN public.mentor_applications application ON application.id = interview.application_id
  WHERE interview.id = p_interview_id
    AND interview.status = 'scheduled'
    AND application.submitted_at IS NOT NULL
    AND application.status IN ('pending_verification', 'verification_failed', 'pending_admin_approval')
  FOR UPDATE OF interview, application;
  IF application_id IS NULL THEN
    RAISE EXCEPTION 'This interview is not available for assessment.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.mentor_interview_assessments (
    interview_id, decision, competency_score, communication_score, internal_notes,
    applicant_feedback, recorded_by
  )
  VALUES (
    p_interview_id, decision, p_competency_score, p_communication_score, notes,
    applicant_feedback, actor_id
  );

  UPDATE public.mentor_interviews
  SET status = 'completed', updated_by = actor_id, updated_at = now()
  WHERE id = p_interview_id;

  UPDATE public.mentor_applications
  SET competency_verified = (decision = 'pass'),
      status = CASE WHEN decision = 'pass' THEN 'pending_admin_approval' ELSE 'verification_failed' END,
      rejection_reason = CASE WHEN decision = 'pass' THEN NULL ELSE applicant_feedback END,
      reviewed_by = actor_id,
      updated_at = now()
  WHERE id = application_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_submit_mentor_interview_assessment(uuid, text, integer, integer, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_submit_mentor_interview_assessment(uuid, text, integer, integer, text, text)
  TO authenticated;

CREATE FUNCTION public.admin_get_mentor_interview_email_payload(p_interview_id uuid)
RETURNS TABLE (
  recipient_email text,
  recipient_name text,
  scheduled_at timestamptz,
  duration_minutes smallint,
  timezone text,
  meeting_url text,
  status text,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT profile.email, profile.full_name, interview.scheduled_at,
    interview.duration_minutes, interview.timezone, interview.meeting_url,
    interview.status, interview.updated_at
  FROM public.mentor_interviews interview
  JOIN public.mentor_applications application ON application.id = interview.application_id
  JOIN public.profiles profile ON profile.id = application.user_id
  WHERE interview.id = p_interview_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_mentor_interview_email_payload(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_mentor_interview_email_payload(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_approve_mentor_application(application_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  applicant_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;

  SELECT ma.user_id
  INTO applicant_id
  FROM public.mentor_applications AS ma
  WHERE ma.id = admin_approve_mentor_application.application_id
    AND ma.status = 'pending_admin_approval'
    AND ma.identity_verified = true
    AND ma.competency_verified = true
    AND ma.admin_approved = false
    AND EXISTS (
      SELECT 1
      FROM public.mentor_interviews interview
      JOIN public.mentor_interview_assessments assessment ON assessment.interview_id = interview.id
      WHERE interview.application_id = ma.id
        AND interview.status = 'completed'
        AND assessment.decision = 'pass'
    )
  FOR UPDATE;

  IF applicant_id IS NULL THEN
    RAISE EXCEPTION 'Application requires identity verification and a passed interview assessment before approval.';
  END IF;

  UPDATE public.mentor_applications AS ma
  SET status = 'approved',
      admin_approved = true,
      approved_at = pg_catalog.timezone('utc'::text, pg_catalog.now()),
      reviewed_by = auth.uid(),
      updated_at = pg_catalog.timezone('utc'::text, pg_catalog.now())
  WHERE ma.id = admin_approve_mentor_application.application_id
    AND ma.status = 'pending_admin_approval'
    AND ma.identity_verified = true
    AND ma.competency_verified = true
    AND ma.admin_approved = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application approval update failed';
  END IF;

  UPDATE public.profiles AS profile
  SET role = 'mentor',
      updated_at = pg_catalog.timezone('utc'::text, pg_catalog.now())
  WHERE profile.id = applicant_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_approve_mentor_application(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_approve_mentor_application(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
