BEGIN;

-- All directory visitors receive the same public projection, including signed-in participants.
CREATE OR REPLACE FUNCTION public.is_published_talent(p_student_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.learner_profiles lp JOIN public.profiles p ON p.id = lp.user_id
    WHERE lp.user_id = p_student_id AND p.role = 'learner' AND lp.employer_visibility AND lp.profile_complete
      AND public.has_approved_mentor_recommendation(lp.user_id));
$$;
REVOKE ALL ON FUNCTION public.is_published_talent(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_published_talent(uuid) TO anon, authenticated;

DROP POLICY IF EXISTS "Public can view talent profiles" ON public.learner_profiles;
DROP POLICY IF EXISTS "Public can view accepted student recommendations" ON public.student_recommendations;
DROP POLICY IF EXISTS "Public can view discovered talent identities" ON public.profiles;
DROP POLICY IF EXISTS "Public can view published workshop hosts" ON public.profiles;
CREATE POLICY "Public can view published workshop hosts" ON public.profiles FOR SELECT TO anon, authenticated
USING (EXISTS (SELECT 1 FROM public.workshops w WHERE w.mentor_id = profiles.id AND w.status IN ('published','completed')));
REVOKE ALL ON public.learner_profiles, public.student_recommendations FROM anon;
REVOKE SELECT (email) ON public.profiles FROM anon;
-- Only the publication check needs the underlying, potentially private consent state.
REVOKE ALL ON FUNCTION public.has_approved_mentor_recommendation(uuid) FROM PUBLIC, anon, authenticated;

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
    SELECT jsonb_agg(jsonb_build_object('id', sr.id, 'mentorId', m.id, 'mentorName', m.full_name,
      'mentorAvatar', m.avatar_url, 'professionalTitle', mp.professional_title, 'recommendation', sr.recommendation,
      'strengths', sr.strengths, 'careerAreas', sr.career_areas, 'createdAt', sr.created_at)
      ORDER BY sr.created_at DESC, sr.id) AS items, max(sr.updated_at) AS latest
    FROM public.student_recommendations sr JOIN public.profiles m ON m.id = sr.mentor_id
    JOIN public.mentor_profiles mp ON mp.user_id = m.id
    WHERE sr.student_id = p.id AND sr.student_approval_status = 'accepted' AND sr.admin_action <> 'hidden'
      AND public.is_approved_mentor(sr.mentor_id)
  ) r
  WHERE (p_student_id IS NULL OR p.id = p_student_id) AND p.role = 'learner'
    AND lp.employer_visibility AND lp.profile_complete AND r.items IS NOT NULL
  ORDER BY r.latest DESC, p.id;
$$;
REVOKE ALL ON FUNCTION public.list_public_talent(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_public_talent(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_talent_visibility(p_student_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501'; END IF;
  UPDATE public.learner_profiles SET employer_visibility = false WHERE user_id = p_student_id AND employer_visibility;
  IF NOT FOUND THEN RAISE EXCEPTION 'This learner is already private or unavailable'; END IF;
  INSERT INTO public.admin_action_logs(admin_id, action, target_id, target_type)
  VALUES (auth.uid(), 'Revoked Public Employer Visibility', p_student_id::text, 'profile');
END;
$$;
REVOKE ALL ON FUNCTION public.admin_revoke_talent_visibility(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_talent_visibility(uuid) TO authenticated;

DROP POLICY IF EXISTS "Public can create employer contact requests" ON public.employer_contact_requests;
CREATE POLICY "Public can create employer contact requests" ON public.employer_contact_requests
FOR INSERT TO anon, authenticated WITH CHECK (public.is_published_talent(learner_id)
  AND sender_user_id IS NOT DISTINCT FROM (SELECT auth.uid()) AND status = 'pending'
  AND learner_reply IS NULL AND conversation_id IS NULL AND responded_at IS NULL);
REVOKE ALL ON public.employer_contact_requests FROM anon;
GRANT INSERT (learner_id, employer_name, employer_email, employer_role, company_name, reason,
  message, sender_user_id, status) ON public.employer_contact_requests TO anon;

COMMIT;
