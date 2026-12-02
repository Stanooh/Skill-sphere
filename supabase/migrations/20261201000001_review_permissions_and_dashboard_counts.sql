BEGIN;

-- Drafts carry applicant input. Review decisions and ownership are assigned separately.
REVOKE INSERT, UPDATE ON public.mentor_applications, public.mentor_application_skills FROM PUBLIC, anon, authenticated;
GRANT INSERT (id, user_id, professional_headline, biography, location, linkedin_url, github_url, portfolio_url, updated_at),
  UPDATE (professional_headline, biography, location, linkedin_url, github_url, portfolio_url, updated_at,
    identity_verified, competency_verified, status, rejection_reason, reviewed_by)
  ON public.mentor_applications TO authenticated;
GRANT INSERT (application_id, skill_id, skill_name, evidence_data, status, updated_at),
  UPDATE (application_id, skill_id, skill_name, evidence_data, status, feedback, reviewed_at, updated_at)
  ON public.mentor_application_skills TO authenticated;

DROP POLICY IF EXISTS "Applicants can create application skills" ON public.mentor_application_skills;
CREATE POLICY "Applicants can create application skills" ON public.mentor_application_skills
FOR INSERT TO authenticated WITH CHECK (
  status = 'pending' AND feedback IS NULL AND reviewed_at IS NULL
  AND EXISTS (SELECT 1 FROM public.mentor_applications a WHERE a.id = application_id
    AND a.user_id = (SELECT auth.uid()) AND a.status IN ('not_applied', 'verification_failed'))
);

CREATE OR REPLACE FUNCTION public.is_verified_approved_mentor(check_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.mentor_applications a JOIN public.profiles p ON p.id = a.user_id
    WHERE a.user_id = check_user_id AND p.role = 'mentor' AND a.status = 'approved'
      AND a.identity_verified AND a.competency_verified AND a.admin_approved);
$$;
REVOKE ALL ON FUNCTION public.is_verified_approved_mentor(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_verified_approved_mentor(uuid) TO authenticated;

DROP POLICY IF EXISTS "Mentors can update their own workshops" ON public.workshops;
CREATE POLICY "Mentors can update their own workshops" ON public.workshops
FOR UPDATE TO authenticated USING (mentor_id = (SELECT auth.uid()))
WITH CHECK (mentor_id = (SELECT auth.uid()) AND (status <> 'published' OR public.is_approved_mentor(mentor_id)));
-- The separate admin workshop policy continues to authorize moderation.

-- Each aggregate sees the same database snapshot and is independent of the Data API row limit.
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS TABLE ("totalUsers" bigint, "totalLearners" bigint, "totalMentors" bigint, "totalAdmins" bigint,
  "activatedMentors" bigint, "pendingApplications" bigint, "totalApplications" bigint,
  "totalWorkshops" bigint, "publishedWorkshops" bigint, "totalWorkshopRegistrations" bigint,
  "totalSessions" bigint, "activeSessions" bigint, "completedSessions" bigint, "pendingSessions" bigint,
  "totalSkills" bigint, "totalNotifications" bigint)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT p.*, (SELECT count(*) FROM public.mentor_profiles WHERE activated),
    a.*, w.*, s.*, (SELECT count(*) FROM public.skills), (SELECT count(*) FROM public.notifications)
  FROM (SELECT count(*), count(*) FILTER (WHERE role = 'learner'), count(*) FILTER (WHERE role = 'mentor'),
          count(*) FILTER (WHERE role = 'admin') FROM public.profiles) p
  CROSS JOIN (SELECT count(*) FILTER (WHERE status IN ('pending_verification', 'pending_admin_approval')), count(*)
          FROM public.mentor_applications) a
  CROSS JOIN (SELECT count(*), count(*) FILTER (WHERE status = 'published'), coalesce(sum(registered_count), 0)
          FROM public.workshops) w
  CROSS JOIN (SELECT count(*), count(*) FILTER (WHERE status = 'accepted'), count(*) FILTER (WHERE status = 'completed'),
          count(*) FILTER (WHERE status = 'pending') FROM public.sessions) s;
END;
$$;
REVOKE ALL ON FUNCTION public.get_admin_dashboard_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;

COMMIT;
