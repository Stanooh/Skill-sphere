BEGIN;

-- Reviews are public feedback. Keep private interaction references out of client reads.
REVOKE SELECT ON public.mentor_reviews FROM PUBLIC, anon, authenticated;
REVOKE SELECT (session_id, workshop_id) ON public.mentor_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, mentor_id, learner_id, rating, review, created_at, updated_at)
  ON public.mentor_reviews TO anon, authenticated;

-- An eligible reviewer may attach only their own relevant booking.
DROP POLICY IF EXISTS "Eligible learners can create reviews" ON public.mentor_reviews;
CREATE POLICY "Eligible learners can create reviews" ON public.mentor_reviews
FOR INSERT TO authenticated WITH CHECK (
  learner_id = (SELECT auth.uid())
  AND public.can_learner_rate_mentor(learner_id, mentor_id)
  AND (session_id IS NULL OR EXISTS (
    SELECT 1 FROM public.sessions s
    WHERE s.id = mentor_reviews.session_id AND s.learner_id = mentor_reviews.learner_id
      AND s.mentor_id = mentor_reviews.mentor_id AND s.status IN ('accepted', 'completed')
  ))
  AND (workshop_id IS NULL OR EXISTS (
    SELECT 1 FROM public.workshop_registrations r JOIN public.workshops w ON w.id = r.workshop_id
    WHERE r.workshop_id = mentor_reviews.workshop_id AND r.learner_id = mentor_reviews.learner_id
      AND w.mentor_id = mentor_reviews.mentor_id
  ))
);

COMMIT;
