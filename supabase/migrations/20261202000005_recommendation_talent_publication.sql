BEGIN;

CREATE OR REPLACE FUNCTION public.is_complete_student_recommendation(
  p_recommendation text, p_strengths text[], p_career_areas text[]
)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT char_length(regexp_replace(p_recommendation, '^[[:space:]]+|[[:space:]]+$', '', 'g')) >= 40
    AND EXISTS (SELECT 1 FROM unnest(p_strengths) AS strength(value) WHERE strength.value ~ '[^[:space:]]')
    AND EXISTS (SELECT 1 FROM unnest(p_career_areas) AS area(value) WHERE area.value ~ '[^[:space:]]');
$$;
REVOKE ALL ON FUNCTION public.is_complete_student_recommendation(text, text[], text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_complete_student_recommendation(text, text[], text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_recommendation_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_complete_student_recommendation(NEW.recommendation, NEW.strengths, NEW.career_areas) THEN
      RAISE EXCEPTION 'A recommendation requires at least 40 characters, a strength and a career area' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.student_approval_status IS DISTINCT FROM OLD.student_approval_status AND auth.uid() IS DISTINCT FROM OLD.student_id THEN
    RAISE EXCEPTION 'Only the learner can give consent' USING ERRCODE = '42501';
  END IF;
  IF NEW.admin_action IS DISTINCT FROM OLD.admin_action AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF ROW(NEW.strengths, NEW.technical_skills, NEW.communication_assessment,
    NEW.problem_solving_assessment, NEW.achievements, NEW.career_areas, NEW.recommendation)
    IS DISTINCT FROM ROW(OLD.strengths, OLD.technical_skills, OLD.communication_assessment,
    OLD.problem_solving_assessment, OLD.achievements, OLD.career_areas, OLD.recommendation) THEN
    IF auth.uid() IS DISTINCT FROM OLD.mentor_id OR NOT public.is_approved_mentor(OLD.mentor_id)
      OR NOT EXISTS (
        SELECT 1 FROM public.sessions s WHERE s.mentor_id = OLD.mentor_id AND s.learner_id = OLD.student_id
      ) THEN
      RAISE EXCEPTION 'Only the approved author with a mentorship relationship can edit this recommendation' USING ERRCODE = '42501';
    END IF;
    IF NOT public.is_complete_student_recommendation(NEW.recommendation, NEW.strengths, NEW.career_areas) THEN
      RAISE EXCEPTION 'A recommendation requires at least 40 characters, a strength and a career area' USING ERRCODE = '23514';
    END IF;
    NEW.student_approval_status := 'pending';
    IF OLD.admin_action = 'endorsed' THEN NEW.admin_action := 'none'; END IF;
  END IF;
  NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_recommendation_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS check_recommendation_change ON public.student_recommendations;
CREATE TRIGGER check_recommendation_change BEFORE INSERT OR UPDATE ON public.student_recommendations
FOR EACH ROW EXECUTE FUNCTION public.check_recommendation_change();

-- Both directory reads and the employer contact policy use the same set of endorsements.
CREATE OR REPLACE VIEW public.published_student_recommendations WITH (security_invoker = true) AS
SELECT sr.id, sr.student_id, sr.mentor_id, sr.recommendation, sr.strengths, sr.career_areas,
  sr.created_at, sr.updated_at, m.full_name AS mentor_name, m.avatar_url AS mentor_avatar, mp.professional_title
FROM public.student_recommendations sr
JOIN public.profiles m ON m.id = sr.mentor_id
JOIN public.mentor_profiles mp ON mp.user_id = sr.mentor_id
WHERE sr.student_approval_status = 'accepted' AND sr.admin_action <> 'hidden'
  AND public.is_approved_mentor(sr.mentor_id)
  AND public.is_complete_student_recommendation(sr.recommendation, sr.strengths, sr.career_areas);
REVOKE ALL ON public.published_student_recommendations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.has_approved_mentor_recommendation(p_student_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.published_student_recommendations WHERE student_id = p_student_id);
$$;

CREATE OR REPLACE FUNCTION public.list_public_talent(p_student_id uuid DEFAULT NULL)
RETURNS TABLE (student_id uuid, full_name text, avatar_url text, bio text, location text, education text,
  learning_goal text, skill_levels jsonb, skills jsonb, endorsements jsonb, published_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, p.full_name, p.avatar_url, lp.bio, lp.location, lp.education, lp.learning_goal,
    COALESCE((SELECT jsonb_object_agg(s.id, lp.skill_levels -> s.id) FROM public.skills s
      WHERE lp.skill_ids ? s.id AND lp.skill_levels ->> s.id IN ('beginner','intermediate','advanced','expert')), '{}'::jsonb),
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category) ORDER BY s.name)
      FROM public.skills s WHERE lp.skill_ids ? s.id), '[]'::jsonb),
    r.items, r.latest
  FROM public.learner_profiles lp JOIN public.profiles p ON p.id = lp.user_id
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id', sr.id, 'mentorId', sr.mentor_id, 'mentorName', sr.mentor_name,
      'mentorAvatar', sr.mentor_avatar, 'professionalTitle', sr.professional_title, 'recommendation', sr.recommendation,
      'strengths', sr.strengths, 'careerAreas', sr.career_areas, 'createdAt', sr.created_at)
      ORDER BY sr.created_at DESC, sr.id) AS items, max(sr.updated_at) AS latest
    FROM public.published_student_recommendations sr
    WHERE sr.student_id = p.id
  ) r
  WHERE (p_student_id IS NULL OR p.id = p_student_id) AND p.role = 'learner'
    AND lp.employer_visibility AND lp.profile_complete AND r.items IS NOT NULL
  ORDER BY r.latest DESC, p.id;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_student_recommendation(
  p_recommendation_id uuid, p_decision text, p_expected_updated_at timestamptz, p_allow_employer_discovery boolean
)
RETURNS SETOF public.student_recommendations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  learner_id uuid := auth.uid();
  reviewed public.student_recommendations;
BEGIN
  IF learner_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = learner_id AND p.role = 'learner'
  ) THEN
    RAISE EXCEPTION 'Learner access required' USING ERRCODE = '42501';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('accepted', 'declined') OR p_expected_updated_at IS NULL
    OR (p_allow_employer_discovery AND p_decision <> 'accepted') THEN
    RAISE EXCEPTION 'A decision and the reviewed recommendation revision are required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.student_recommendations r
  SET student_approval_status = p_decision
  WHERE r.id = p_recommendation_id AND r.student_id = learner_id AND r.updated_at = p_expected_updated_at
  RETURNING r.* INTO reviewed;
  IF NOT FOUND THEN RETURN; END IF;

  IF p_allow_employer_discovery THEN
    IF NOT EXISTS (SELECT 1 FROM public.published_student_recommendations WHERE id = reviewed.id) THEN
      RAISE EXCEPTION 'This recommendation is currently ineligible for employer discovery' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.learner_profiles AS lp (user_id, employer_visibility) VALUES (learner_id, true)
    ON CONFLICT (user_id) DO UPDATE SET employer_visibility = true WHERE NOT lp.employer_visibility;
  END IF;
  RETURN NEXT reviewed;
END;
$$;
REVOKE ALL ON FUNCTION public.respond_to_student_recommendation(uuid, text, timestamptz, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_student_recommendation(uuid, text, timestamptz, boolean) TO authenticated;

-- Existing callers can still consent to the recommendation alone.
CREATE OR REPLACE FUNCTION public.respond_to_student_recommendation(
  p_recommendation_id uuid, p_decision text, p_expected_updated_at timestamptz
)
RETURNS SETOF public.student_recommendations
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT * FROM public.respond_to_student_recommendation(
    p_recommendation_id, p_decision, p_expected_updated_at, false
  );
$$;

COMMIT;
