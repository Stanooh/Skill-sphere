BEGIN;

-- The learner's decision must match the revision they reviewed.
REVOKE UPDATE (student_approval_status, updated_at) ON public.student_recommendations
  FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Students and admins can update recommendations" ON public.student_recommendations;
DROP POLICY IF EXISTS "Authors and admins can update recommendations" ON public.student_recommendations;
CREATE POLICY "Authors and admins can update recommendations" ON public.student_recommendations
FOR UPDATE TO authenticated
USING ((mentor_id = (SELECT auth.uid()) AND public.is_approved_mentor(mentor_id)) OR public.is_admin())
WITH CHECK ((mentor_id = (SELECT auth.uid()) AND public.is_approved_mentor(mentor_id)) OR public.is_admin());

-- Keep the existing API token strictly increasing even if the clock repeats or moves backward.
CREATE OR REPLACE FUNCTION public.check_recommendation_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  content_changed boolean := ROW(NEW.strengths, NEW.technical_skills, NEW.communication_assessment,
    NEW.problem_solving_assessment, NEW.achievements, NEW.career_areas, NEW.recommendation)
    IS DISTINCT FROM ROW(OLD.strengths, OLD.technical_skills, OLD.communication_assessment,
    OLD.problem_solving_assessment, OLD.achievements, OLD.career_areas, OLD.recommendation);
BEGIN
  IF NEW.student_approval_status IS DISTINCT FROM OLD.student_approval_status AND auth.uid() IS DISTINCT FROM OLD.student_id THEN
    RAISE EXCEPTION 'Only the learner can give consent' USING ERRCODE = '42501';
  END IF;
  IF NEW.admin_action IS DISTINCT FROM OLD.admin_action AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF content_changed THEN
    IF auth.uid() IS DISTINCT FROM OLD.mentor_id OR NOT public.is_approved_mentor(OLD.mentor_id) THEN
      RAISE EXCEPTION 'Only the approved author can edit this recommendation' USING ERRCODE = '42501';
    END IF;
    NEW.student_approval_status := 'pending';
    IF OLD.admin_action = 'endorsed' THEN NEW.admin_action := 'none'; END IF;
  END IF;
  NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_recommendation_change() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.respond_to_student_recommendation(
  p_recommendation_id uuid,
  p_decision text,
  p_expected_updated_at timestamptz
)
RETURNS SETOF public.student_recommendations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  learner_id uuid := auth.uid();
BEGIN
  IF learner_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = learner_id AND p.role = 'learner'
  ) THEN
    RAISE EXCEPTION 'Learner access required' USING ERRCODE = '42501';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('accepted', 'declined') OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'A decision and the reviewed recommendation revision are required' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  UPDATE public.student_recommendations r
  SET student_approval_status = p_decision
  WHERE r.id = p_recommendation_id AND r.student_id = learner_id
    AND r.updated_at = p_expected_updated_at
  RETURNING r.*;
END;
$$;
REVOKE ALL ON FUNCTION public.respond_to_student_recommendation(uuid, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_student_recommendation(uuid, text, timestamptz) TO authenticated;

COMMIT;
