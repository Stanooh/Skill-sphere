-- Migration: Allow approved mentors to view learner_profiles of learners who have
-- sent them a mentorship session request (for Student Recommendations review),
-- while keeping unrecommended learners hidden from public Find Talents.

DROP POLICY IF EXISTS "Mentors can view requesting learners profiles" ON public.learner_profiles;
CREATE POLICY "Mentors can view requesting learners profiles"
ON public.learner_profiles
FOR SELECT
USING (
  public.is_approved_mentor(auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.sessions s
    WHERE s.learner_id = learner_profiles.user_id
      AND s.mentor_id = auth.uid()
  )
);

-- Allow mentors to view learning_roadmaps & roadmap_progress summary for learners who requested them?
-- Keep roadmap_progress strictly private unless needed; learner_profiles + profiles + skills are sufficient.
