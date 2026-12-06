BEGIN;

CREATE INDEX IF NOT EXISTS idx_student_recs_mentor_student_created
  ON public.student_recommendations (mentor_id, student_id, created_at DESC);

REVOKE INSERT ON TABLE public.student_recommendations FROM PUBLIC, anon, authenticated;
REVOKE INSERT (
  mentor_id, student_id, strengths, technical_skills, communication_assessment,
  problem_solving_assessment, achievements, career_areas, recommendation,
  student_approval_status, admin_action
) ON TABLE public.student_recommendations FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Approved mentors can create student recommendations"
  ON public.student_recommendations;

CREATE OR REPLACE FUNCTION public.submit_student_recommendation(
  p_student_id uuid,
  p_strengths text[],
  p_technical_skills text[],
  p_communication_assessment text,
  p_problem_solving_assessment text,
  p_achievements text[],
  p_career_areas text[],
  p_recommendation text
)
RETURNS SETOF public.student_recommendations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mentor_id uuid := auth.uid();
  v_strengths text[] := coalesce(p_strengths, '{}'::text[]);
  v_technical_skills text[] := coalesce(p_technical_skills, '{}'::text[]);
  v_communication_assessment text := coalesce(p_communication_assessment, '');
  v_problem_solving_assessment text := coalesce(p_problem_solving_assessment, '');
  v_achievements text[] := coalesce(p_achievements, '{}'::text[]);
  v_career_areas text[] := coalesce(p_career_areas, '{}'::text[]);
  v_recommendation text := btrim(coalesce(p_recommendation, ''));
  existing public.student_recommendations%ROWTYPE;
  saved public.student_recommendations%ROWTYPE;
BEGIN
  IF v_mentor_id IS NULL OR NOT public.is_approved_mentor(v_mentor_id) THEN
    RAISE EXCEPTION 'Approved mentor access required' USING ERRCODE = '42501';
  END IF;

  IF p_student_id IS NULL OR p_student_id = v_mentor_id OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = p_student_id AND p.role = 'learner'
  ) THEN
    RAISE EXCEPTION 'A valid learner must be selected' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.sessions s
    WHERE s.mentor_id = v_mentor_id AND s.learner_id = p_student_id
  ) THEN
    RAISE EXCEPTION 'You can only recommend a learner you have mentored' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_complete_student_recommendation(v_recommendation, v_strengths, v_career_areas) THEN
    RAISE EXCEPTION 'A recommendation requires at least 40 characters, a strength and a career area'
      USING ERRCODE = '23514';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_mentor_id::text || ':' || p_student_id::text, 0)
  );

  SELECT * INTO existing
  FROM public.student_recommendations r
  WHERE r.mentor_id = v_mentor_id AND r.student_id = p_student_id
  ORDER BY r.created_at DESC, r.id DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF ROW(existing.strengths, existing.technical_skills, existing.communication_assessment,
      existing.problem_solving_assessment, existing.achievements, existing.career_areas, existing.recommendation)
      IS NOT DISTINCT FROM ROW(v_strengths, v_technical_skills, v_communication_assessment,
      v_problem_solving_assessment, v_achievements, v_career_areas, v_recommendation) THEN
      RETURN NEXT existing;
      RETURN;
    END IF;

    UPDATE public.student_recommendations r
    SET strengths = v_strengths,
      technical_skills = v_technical_skills,
      communication_assessment = v_communication_assessment,
      problem_solving_assessment = v_problem_solving_assessment,
      achievements = v_achievements,
      career_areas = v_career_areas,
      recommendation = v_recommendation
    WHERE r.id = existing.id
    RETURNING r.* INTO saved;
  ELSE
    INSERT INTO public.student_recommendations (
      mentor_id, student_id, strengths, technical_skills, communication_assessment,
      problem_solving_assessment, achievements, career_areas, recommendation,
      student_approval_status, admin_action
    )
    VALUES (
      v_mentor_id, p_student_id, v_strengths, v_technical_skills, v_communication_assessment,
      v_problem_solving_assessment, v_achievements, v_career_areas, v_recommendation, 'pending', 'none'
    )
    RETURNING * INTO saved;
  END IF;

  RETURN NEXT saved;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_student_recommendation(
  uuid, text[], text[], text, text, text[], text[], text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_student_recommendation(
  uuid, text[], text[], text, text, text[], text[], text
) TO authenticated;

CREATE OR REPLACE FUNCTION public.notify_on_student_recommendation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  mentor_name text;
  event_version text;
  is_revision boolean;
BEGIN
  is_revision := TG_OP = 'UPDATE';
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.strengths, NEW.technical_skills, NEW.communication_assessment,
      NEW.problem_solving_assessment, NEW.achievements, NEW.career_areas, NEW.recommendation)
      IS NOT DISTINCT FROM ROW(OLD.strengths, OLD.technical_skills, OLD.communication_assessment,
        OLD.problem_solving_assessment, OLD.achievements, OLD.career_areas, OLD.recommendation) THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT coalesce(nullif(btrim(p.full_name), ''), 'A mentor')
  INTO mentor_name
  FROM public.profiles p
  WHERE p.id = NEW.mentor_id;

  event_version := to_char(NEW.updated_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS');
  INSERT INTO public.notifications (
    user_id, notification_type, title, message, related_entity_id, event_key, read
  )
  VALUES (
    NEW.student_id,
    'recommendation_received',
    CASE WHEN is_revision THEN 'Updated Mentor Recommendation' ELSE 'New Mentor Recommendation' END,
    coalesce(mentor_name, 'A mentor') ||
      CASE WHEN is_revision
        THEN ' updated a professional recommendation for your profile. Review the current version to consider it for Find Talents.'
        ELSE ' wrote a professional recommendation for your profile. Review it to decide whether to allow employer discovery.'
      END,
    NEW.id,
    'rec_received:' || NEW.id::text || ':' || event_version,
    false
  )
  ON CONFLICT (user_id, event_key) DO NOTHING;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_on_student_recommendation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_on_student_recommendation ON public.student_recommendations;
CREATE TRIGGER trg_notify_on_student_recommendation
AFTER INSERT OR UPDATE OF strengths, technical_skills, communication_assessment,
  problem_solving_assessment, achievements, career_areas, recommendation
ON public.student_recommendations
FOR EACH ROW EXECUTE FUNCTION public.notify_on_student_recommendation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
        AND tablename = 'student_recommendations'
    ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.student_recommendations;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
