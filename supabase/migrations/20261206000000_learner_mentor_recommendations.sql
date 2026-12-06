BEGIN;

CREATE OR REPLACE FUNCTION public.get_learner_mentor_recommendations()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH learner_profile AS (
    SELECT lp.skill_ids, lp.skill_levels
    FROM public.learner_profiles lp
    JOIN public.profiles p ON p.id = lp.user_id AND p.role = 'learner'
    WHERE lp.user_id = (SELECT auth.uid())
      AND lp.profile_complete
      AND lp.bio ~ '[^[:space:]]'
      AND lp.location ~ '[^[:space:]]'
      AND lp.learning_goal ~ '[^[:space:]]'
      AND jsonb_typeof(lp.skill_levels) = 'object'
  ), saved_skills AS (
    SELECT DISTINCT entry.value #>> '{}' AS id, jsonb_typeof(entry.value) AS value_type
    FROM learner_profile lp
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(lp.skill_ids) = 'array' THEN lp.skill_ids ELSE '[]'::jsonb END
    ) AS entry(value)
  ), learner_skills AS (
    SELECT s.id, s.related_skill_ids
    FROM saved_skills saved
    JOIN public.skills s ON s.id = saved.id
    WHERE saved.value_type = 'string'
  ), learner_setup AS (
    -- Retired catalogue entries cannot match, but valid remaining skills can.
    SELECT count(*) AS skill_count
    FROM learner_skills
    HAVING count(*) > 0 AND NOT EXISTS (
      SELECT 1
      FROM learner_profile lp
      CROSS JOIN saved_skills saved
      WHERE saved.value_type <> 'string'
        OR saved.id !~ '[^[:space:]]'
        OR COALESCE(lp.skill_levels ->> saved.id, '') NOT IN ('beginner', 'intermediate', 'advanced', 'expert')
    )
  ), eligible_mentors AS (
    SELECT mp.id, mp.user_id, mp.professional_title, mp.bio, mp.location, mp.experience_years,
      mp.company, mp.availability, mp.mentorship_areas, mp.skill_ids,
      mp.rating, mp.review_count, mp.avatar_url, mp.created_at, mp.updated_at,
      mp.profile_complete, mp.activated, mp.published, COALESCE(mp.accepting_learners, true) AS accepting_learners,
      jsonb_build_object('id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url) AS profiles
    FROM learner_setup
    CROSS JOIN public.mentor_profiles mp
    JOIN public.profiles p ON p.id = mp.user_id AND p.role = 'mentor'
    WHERE mp.availability IN ('available', 'limited')
      AND COALESCE(mp.accepting_learners, true)
      AND public.is_public_mentor_profile(mp.user_id)
  ), mentor_expertise AS (
    SELECT mentor.user_id AS mentor_id, skill.id, skill.name, skill.category, skill.related_skill_ids,
      min(entry.skill_order) AS skill_order
    FROM eligible_mentors mentor
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(mentor.skill_ids) = 'array' THEN mentor.skill_ids ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS entry(value, skill_order)
    JOIN LATERAL (
      -- Older mentor profiles may have stored skill names or differently cased IDs.
      SELECT s.id, s.name, s.category, s.related_skill_ids
      FROM public.skills s
      WHERE jsonb_typeof(entry.value) = 'string'
        AND (lower(s.id) = lower(entry.value #>> '{}') OR lower(s.name) = lower(entry.value #>> '{}'))
      ORDER BY (s.id = (entry.value #>> '{}')) DESC, (lower(s.id) = lower(entry.value #>> '{}')) DESC, s.id
      LIMIT 1
    ) skill ON true
    GROUP BY mentor.user_id, skill.id, skill.name, skill.category, skill.related_skill_ids
  ), skill_matches AS (
    SELECT expertise.mentor_id, expertise.id AS mentor_skill_id, learner.id AS learner_skill_id,
      expertise.id = learner.id AS direct
    FROM mentor_expertise expertise
    CROSS JOIN learner_skills learner
    WHERE expertise.id = learner.id
      OR (
        (expertise.id = ANY(learner.related_skill_ids) OR learner.id = ANY(expertise.related_skill_ids))
        AND NOT EXISTS (SELECT 1 FROM learner_skills selected WHERE selected.id = expertise.id)
      )
  ), learner_matches AS (
    -- Each selected skill contributes at most once per mentor, at its strongest match.
    SELECT mentor_id, learner_skill_id, bool_or(direct) AS direct
    FROM skill_matches
    GROUP BY mentor_id, learner_skill_id
  ), mentor_matches AS (
    SELECT mentor_id, count(*) FILTER (WHERE direct) AS direct_count, count(*) FILTER (WHERE NOT direct) AS related_count
    FROM learner_matches
    GROUP BY mentor_id
  ), related_expertise AS (
    SELECT DISTINCT skill.mentor_id, skill.mentor_skill_id
    FROM skill_matches skill
    JOIN learner_matches matched
      ON matched.mentor_id = skill.mentor_id AND matched.learner_skill_id = skill.learner_skill_id
    WHERE NOT matched.direct
  ), mentor_skills AS (
    SELECT expertise.mentor_id,
      jsonb_agg(item.skill ORDER BY expertise.skill_order) AS skills,
      jsonb_agg(item.skill ORDER BY expertise.skill_order) FILTER (WHERE selected.id IS NOT NULL) AS matching_skills,
      jsonb_agg(item.skill ORDER BY expertise.skill_order) FILTER (WHERE related.mentor_skill_id IS NOT NULL) AS related_matching_skills
    FROM mentor_expertise expertise
    JOIN mentor_matches matches ON matches.mentor_id = expertise.mentor_id
    LEFT JOIN learner_skills selected ON selected.id = expertise.id
    LEFT JOIN related_expertise related
      ON related.mentor_id = expertise.mentor_id AND related.mentor_skill_id = expertise.id
    CROSS JOIN LATERAL (
      SELECT jsonb_build_object('id', expertise.id, 'name', expertise.name, 'category', expertise.category) AS skill
    ) item
    GROUP BY expertise.mentor_id
  )
  SELECT jsonb_build_object(
    'profile_complete', EXISTS (SELECT 1 FROM learner_setup),
    'recommendations', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(mentor) || jsonb_build_object(
          'skills', skills.skills,
          'matching_skills', COALESCE(skills.matching_skills, '[]'::jsonb),
          'related_matching_skills', COALESCE(skills.related_matching_skills, '[]'::jsonb),
          'match_score', matches.direct_count * (setup.skill_count + 1) + matches.related_count,
          'match_percentage', round(100.0 * matches.direct_count / setup.skill_count)
        ) ORDER BY matches.direct_count DESC, matches.related_count DESC, mentor.availability,
          mentor.rating DESC, mentor.review_count DESC, mentor.user_id
      )
      FROM mentor_matches matches
      JOIN eligible_mentors mentor ON mentor.user_id = matches.mentor_id
      JOIN mentor_skills skills ON skills.mentor_id = matches.mentor_id
      CROSS JOIN learner_setup setup
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_learner_mentor_recommendations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_learner_mentor_recommendations() TO authenticated;

COMMIT;
