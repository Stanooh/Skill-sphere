BEGIN;

-- Existing session consent is the learner's pending request and right to cancel it.
-- Mentor decisions and learner consent are distinct state transitions.
ALTER FUNCTION public.is_admin() SET search_path = '';
ALTER FUNCTION public.is_public_mentor_profile(uuid) SET search_path = '';

-- Role changes are protected by column privileges and prevent_non_admin_role_change.
-- Reading profiles again inside its own UPDATE check makes ordinary name/avatar updates recurse.
DROP POLICY IF EXISTS "Users can update their own profile without changing role" ON public.profiles;
CREATE POLICY "Users can update their own profile without changing role" ON public.profiles
FOR UPDATE TO authenticated USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.is_approved_mentor(check_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.mentor_profiles mp
    JOIN public.mentor_applications a ON a.user_id = mp.user_id
    JOIN public.profiles p ON p.id = mp.user_id
    WHERE mp.user_id = check_user_id AND mp.activated AND p.role = 'mentor'
      AND a.status = 'approved' AND a.identity_verified AND a.competency_verified AND a.admin_approved
  );
$$;
REVOKE ALL ON FUNCTION public.is_approved_mentor(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_approved_mentor(uuid) TO anon, authenticated;

REVOKE ALL ON public.sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT (learner_id, mentor_id, title, description, scheduled_date, duration_minutes, status),
  UPDATE (status, updated_at) ON public.sessions TO authenticated;

DROP POLICY IF EXISTS "Learners can request sessions with approved mentors" ON public.sessions;
CREATE POLICY "Learners can request sessions with approved mentors" ON public.sessions
FOR INSERT TO authenticated WITH CHECK (
  learner_id = (SELECT auth.uid()) AND learner_id <> mentor_id AND status = 'pending'
  AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'learner')
  AND public.is_approved_mentor(mentor_id) AND public.is_mentor_accepting_requests(mentor_id)
);

DROP POLICY IF EXISTS "Session participants can update session status" ON public.sessions;
CREATE POLICY "Session participants can update session status" ON public.sessions FOR UPDATE TO authenticated
USING (learner_id = (SELECT auth.uid()) OR (mentor_id = (SELECT auth.uid()) AND public.is_approved_mentor(mentor_id)) OR public.is_admin())
WITH CHECK (learner_id = (SELECT auth.uid()) OR (mentor_id = (SELECT auth.uid()) AND public.is_approved_mentor(mentor_id)) OR public.is_admin());

CREATE OR REPLACE FUNCTION public.check_session_decision()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF public.is_admin() AND OLD.status IN ('pending', 'accepted') AND NEW.status = 'cancelled' THEN
    INSERT INTO public.admin_action_logs(admin_id, action, target_id, target_type, note)
    VALUES (auth.uid(), 'Cancelled mentorship session', OLD.id::text, 'session', 'Administrator moderation');
  ELSIF (auth.uid() = OLD.learner_id AND OLD.status IN ('pending', 'accepted') AND NEW.status = 'cancelled')
     OR (auth.uid() = OLD.mentor_id AND public.is_approved_mentor(OLD.mentor_id) AND
       ((OLD.status = 'pending' AND NEW.status IN ('accepted', 'declined')) OR
        (OLD.status = 'accepted' AND NEW.status = 'completed'))) THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'This session decision is not available' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_session_decision() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS check_session_decision ON public.sessions;
CREATE TRIGGER check_session_decision BEFORE UPDATE ON public.sessions
FOR EACH ROW EXECUTE FUNCTION public.check_session_decision();

-- The requesting-learner policy covers learner_profiles. The mentor's roster also reads identities.
DROP POLICY IF EXISTS "Mentors can read requesting learner identities" ON public.profiles;
CREATE POLICY "Mentors can read requesting learner identities" ON public.profiles FOR SELECT TO authenticated
USING (public.is_approved_mentor((SELECT auth.uid())) AND EXISTS (
  SELECT 1 FROM public.sessions s WHERE s.learner_id = profiles.id AND s.mentor_id = (SELECT auth.uid())
));

REVOKE ALL ON public.student_recommendations FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.student_recommendations TO authenticated;
GRANT INSERT (mentor_id, student_id, strengths, technical_skills, communication_assessment,
  problem_solving_assessment, achievements, career_areas, recommendation, student_approval_status, admin_action),
  UPDATE (strengths, technical_skills, communication_assessment, problem_solving_assessment,
    achievements, career_areas, recommendation, student_approval_status, admin_action, updated_at)
  ON public.student_recommendations TO authenticated;

DROP POLICY IF EXISTS "Approved mentors can create student recommendations" ON public.student_recommendations;
CREATE POLICY "Approved mentors can create student recommendations" ON public.student_recommendations
FOR INSERT TO authenticated WITH CHECK (
  mentor_id = (SELECT auth.uid()) AND public.is_approved_mentor(mentor_id) AND mentor_id <> student_id
  AND student_approval_status = 'pending' AND admin_action = 'none'
  AND EXISTS (SELECT 1 FROM public.sessions s WHERE s.mentor_id = (SELECT auth.uid()) AND s.learner_id = student_id)
);

DROP POLICY IF EXISTS "Students and admins can update recommendations" ON public.student_recommendations;
CREATE POLICY "Students and admins can update recommendations" ON public.student_recommendations
FOR UPDATE TO authenticated
USING (student_id = (SELECT auth.uid()) OR (mentor_id = (SELECT auth.uid()) AND public.is_approved_mentor(mentor_id)) OR public.is_admin())
WITH CHECK (student_id = (SELECT auth.uid()) OR (mentor_id = (SELECT auth.uid()) AND public.is_approved_mentor(mentor_id)) OR public.is_admin());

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
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_recommendation_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS check_recommendation_change ON public.student_recommendations;
CREATE TRIGGER check_recommendation_change BEFORE UPDATE ON public.student_recommendations
FOR EACH ROW EXECUTE FUNCTION public.check_recommendation_change();

DROP POLICY IF EXISTS "Mentors can withdraw their recommendations" ON public.student_recommendations;
CREATE POLICY "Mentors can withdraw their recommendations" ON public.student_recommendations
FOR DELETE TO authenticated USING (mentor_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.admin_remove_recommendation(p_id uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.student_recommendations WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recommendation no longer exists'; END IF;
  INSERT INTO public.admin_action_logs(admin_id, action, target_id, target_type, note)
  VALUES (auth.uid(), 'Removed Inappropriate Mentor Recommendation', p_id::text, 'recommendation', p_note);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_remove_recommendation(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_recommendation(uuid, text) TO authenticated;

REVOKE ALL ON public.admin_action_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT (admin_id, action, target_id, target_type, note) ON public.admin_action_logs TO authenticated;
DROP POLICY IF EXISTS "Admins can manage action logs" ON public.admin_action_logs;
DROP POLICY IF EXISTS "Admins can read audit entries" ON public.admin_action_logs;
CREATE POLICY "Admins can read audit entries" ON public.admin_action_logs FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "Admins can record their actions" ON public.admin_action_logs;
CREATE POLICY "Admins can record their actions" ON public.admin_action_logs FOR INSERT TO authenticated
WITH CHECK (public.is_admin() AND admin_id = (SELECT auth.uid()));

COMMIT;
