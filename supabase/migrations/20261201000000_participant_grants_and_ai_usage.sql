BEGIN;

-- Older tables inherited Supabase's table-wide default privileges.
REVOKE ALL ON public.messages, public.conversations, public.saved_mentors, public.learner_profiles,
  public.learning_roadmaps, public.roadmap_progress, public.ai_usage, public.career_conversations,
  public.career_messages, public.skills, public.mentor_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.skills, public.mentor_reviews TO anon, authenticated;
GRANT SELECT ON public.messages, public.conversations, public.saved_mentors, public.learner_profiles,
  public.learning_roadmaps, public.roadmap_progress, public.ai_usage, public.career_conversations,
  public.career_messages TO authenticated;
GRANT INSERT (conversation_id, sender_id, content), UPDATE (read_at) ON public.messages TO authenticated;
GRANT INSERT (learner_id, mentor_id, last_message_at) ON public.conversations TO authenticated;
GRANT INSERT (learner_id, mentor_id), DELETE ON public.saved_mentors TO authenticated;
GRANT INSERT (id, name, category, related_skill_ids), UPDATE (name, category, related_skill_ids), DELETE
  ON public.skills TO authenticated;
GRANT INSERT (user_id, bio, location, education, learning_goal, target_timeframe, available_hours_per_week,
  skill_ids, skill_levels, profile_complete, employer_visibility, updated_at),
  UPDATE (user_id, bio, location, education, learning_goal, target_timeframe, available_hours_per_week,
  skill_ids, skill_levels, profile_complete, employer_visibility, updated_at) ON public.learner_profiles TO authenticated;
GRANT INSERT (user_id, title, career_goal, starting_level, target_level, estimated_duration, roadmap_data),
  UPDATE (status), DELETE ON public.learning_roadmaps TO authenticated;
GRANT INSERT (roadmap_id, user_id, stage_id, item_id, item_type, completed, completed_at, updated_at),
  UPDATE (roadmap_id, user_id, stage_id, item_id, item_type, completed, completed_at, updated_at)
  ON public.roadmap_progress TO authenticated;
GRANT INSERT (user_id, title), UPDATE (title, updated_at), DELETE ON public.career_conversations TO authenticated;
GRANT INSERT (user_id, conversation_id, role, content) ON public.career_messages TO authenticated;
GRANT INSERT (mentor_id, learner_id, session_id, workshop_id, rating, review, updated_at),
  UPDATE (rating, review, updated_at), DELETE ON public.mentor_reviews TO authenticated;

REVOKE ALL ON public.employer_contact_requests FROM authenticated;
GRANT SELECT, INSERT (learner_id, employer_name, employer_email, employer_role, company_name, reason,
  message, sender_user_id, status), UPDATE (status, learner_reply, responded_at, conversation_id)
  ON public.employer_contact_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.can_learner_rate_mentor(p_learner_id uuid, p_mentor_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT p_learner_id = (SELECT auth.uid()) AND p_learner_id <> p_mentor_id
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_learner_id AND p.role = 'learner')
    AND public.is_approved_mentor(p_mentor_id) AND (
      EXISTS (SELECT 1 FROM public.sessions s WHERE s.learner_id = p_learner_id AND s.mentor_id = p_mentor_id
        AND s.status IN ('accepted', 'completed'))
      OR EXISTS (SELECT 1 FROM public.workshop_registrations r JOIN public.workshops w ON w.id = r.workshop_id
        WHERE r.learner_id = p_learner_id AND w.mentor_id = p_mentor_id)
    );
$$;
REVOKE ALL ON FUNCTION public.can_learner_rate_mentor(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_learner_rate_mentor(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_skills_with_mentor_counts()
RETURNS TABLE (skill_id text, skill_name text, category text, mentor_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT s.id, s.name, s.category, count(mp.user_id)
  FROM public.skills s LEFT JOIN public.mentor_profiles mp
    ON mp.skill_ids ? s.id AND public.is_public_mentor_profile(mp.user_id)
  GROUP BY s.id, s.name, s.category ORDER BY s.category, s.name;
$$;
REVOKE ALL ON FUNCTION public.get_skills_with_mentor_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_skills_with_mentor_counts() TO anon, authenticated;

-- Reserve one generation attempt before contacting the provider, even under parallel requests.
DROP POLICY IF EXISTS "Learners can manage their own AI usage" ON public.ai_usage;
DROP POLICY IF EXISTS "Learners can read their AI usage" ON public.ai_usage;
CREATE POLICY "Learners can read their AI usage" ON public.ai_usage FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE OR REPLACE FUNCTION public.reserve_ai_request(p_endpoint text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  hourly_limit integer := CASE p_endpoint WHEN 'career-advisor' THEN 20 WHEN 'roadmap' THEN 10 END;
BEGIN
  IF hourly_limit IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'learner'
  ) THEN RAISE EXCEPTION 'Learner access and a valid endpoint are required' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.ai_usage(user_id, endpoint, request_count, window_start)
  VALUES (auth.uid(), p_endpoint, 1, date_trunc('hour', now(), 'UTC'))
  ON CONFLICT (user_id, endpoint, window_start) DO UPDATE
    SET request_count = public.ai_usage.request_count + 1, updated_at = now()
    WHERE public.ai_usage.request_count < hourly_limit;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_ai_request(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_request(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_career_exchange(p_conversation_id uuid, p_question text, p_answer text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE conversation uuid;
BEGIN
  IF p_conversation_id IS NULL THEN
    INSERT INTO public.career_conversations (user_id, title) VALUES (auth.uid(), 'Career conversation')
      RETURNING id INTO conversation;
  ELSE
    UPDATE public.career_conversations SET updated_at = clock_timestamp()
      WHERE id = p_conversation_id AND user_id = auth.uid() RETURNING id INTO STRICT conversation;
  END IF;
  INSERT INTO public.career_messages(conversation_id, user_id, role, content) VALUES
    (conversation, auth.uid(), 'user', p_question), (conversation, auth.uid(), 'assistant', p_answer);
  RETURN conversation;
END;
$$;
REVOKE ALL ON FUNCTION public.save_career_exchange(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_career_exchange(uuid,text,text) TO authenticated;

COMMIT;
