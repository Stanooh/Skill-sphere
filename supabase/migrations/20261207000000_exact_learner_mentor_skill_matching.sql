CREATE OR REPLACE FUNCTION public.get_learner_mentor_recommendations()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH learner_profile AS (
    SELECT lp.skill_ids, lp.skill_levels, lp.profile_complete, lp.bio, lp.location, lp.learning_goal
    FROM public.learner_profiles lp
    JOIN public.profiles p ON p.id = lp.user_id AND p.role = 'learner'
    WHERE lp.user_id = (SELECT auth.uid())
  ), saved_skills AS (
    SELECT DISTINCT entry.value #>> '{}' AS id
    FROM learner_profile lp
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(lp.skill_ids) = 'array' THEN lp.skill_ids ELSE '[]'::jsonb END
    ) AS entry(value)
    WHERE jsonb_typeof(entry.value) = 'string'
      AND (entry.value #>> '{}') ~ '[^[:space:]]'
  ), learner_skills AS (
    SELECT s.id, s.name, s.category
    FROM saved_skills saved
    JOIN public.skills s ON s.id = saved.id
  ), learner_setup AS (
    SELECT count(*) AS skill_count
    FROM learner_profile lp
    CROSS JOIN learner_skills skill
    WHERE lp.profile_complete
      AND lp.bio ~ '[^[:space:]]'
      AND lp.location ~ '[^[:space:]]'
      AND lp.learning_goal ~ '[^[:space:]]'
      AND jsonb_typeof(lp.skill_levels) = 'object'
      AND COALESCE(lp.skill_levels ->> skill.id, '') IN ('beginner', 'intermediate', 'advanced', 'expert')
    HAVING count(*) > 0
      AND NOT EXISTS (
        SELECT 1
        FROM learner_profile lp2
        CROSS JOIN learner_skills skill2
        WHERE COALESCE(lp2.skill_levels ->> skill2.id, '') NOT IN ('beginner', 'intermediate', 'advanced', 'expert')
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
    SELECT mentor.user_id AS mentor_id, skill.id, skill.name, skill.category,
      min(entry.skill_order) AS skill_order
    FROM eligible_mentors mentor
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(mentor.skill_ids) = 'array' THEN mentor.skill_ids ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS entry(value, skill_order)
    JOIN LATERAL (
      SELECT s.id, s.name, s.category
      FROM public.skills s
      WHERE jsonb_typeof(entry.value) = 'string'
        AND (
          s.id = btrim(entry.value #>> '{}')
          OR (
            lower(btrim(s.id)) = lower(btrim(entry.value #>> '{}'))
            AND NOT EXISTS (
              SELECT 1
              FROM public.skills same_id
              WHERE lower(btrim(same_id.id)) = lower(btrim(entry.value #>> '{}'))
                AND same_id.id <> s.id
            )
          )
          OR (
            lower(btrim(s.name)) = lower(btrim(entry.value #>> '{}'))
            AND NOT EXISTS (
              SELECT 1
              FROM public.skills same_name
              WHERE lower(btrim(same_name.name)) = lower(btrim(entry.value #>> '{}'))
                AND same_name.id <> s.id
            )
          )
        )
      ORDER BY (s.id = btrim(entry.value #>> '{}')) DESC,
        (lower(btrim(s.id)) = lower(btrim(entry.value #>> '{}'))) DESC, s.id
      LIMIT 1
    ) skill ON true
    GROUP BY mentor.user_id, skill.id, skill.name, skill.category
  ), skill_matches AS (
    SELECT expertise.mentor_id, expertise.id AS mentor_skill_id, learner.id AS learner_skill_id
    FROM mentor_expertise expertise
    JOIN learner_skills learner ON learner.id = expertise.id
  ), mentor_matches AS (
    SELECT mentor_id, count(*) AS direct_count
    FROM skill_matches
    GROUP BY mentor_id
  ), mentor_skills AS (
    SELECT expertise.mentor_id,
      jsonb_agg(item.skill ORDER BY expertise.skill_order) AS skills,
      jsonb_agg(item.skill ORDER BY expertise.skill_order)
        FILTER (WHERE selected.id IS NOT NULL) AS matching_skills
    FROM mentor_expertise expertise
    JOIN mentor_matches matches ON matches.mentor_id = expertise.mentor_id
    LEFT JOIN learner_skills selected ON selected.id = expertise.id
    CROSS JOIN LATERAL (
      SELECT jsonb_build_object('id', expertise.id, 'name', expertise.name, 'category', expertise.category) AS skill
    ) item
    GROUP BY expertise.mentor_id
  )
  SELECT jsonb_build_object(
    'profile_complete', EXISTS (SELECT 1 FROM learner_setup),
    'has_selected_skills', EXISTS (SELECT 1 FROM learner_skills),
    'recommendations', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(mentor) || jsonb_build_object(
          'skills', skills.skills,
          'matching_skills', COALESCE(skills.matching_skills, '[]'::jsonb),
          'related_matching_skills', '[]'::jsonb,
          'match_score', matches.direct_count * (setup.skill_count + 1),
          'match_percentage', round(100.0 * matches.direct_count / setup.skill_count)
        ) ORDER BY matches.direct_count DESC, mentor.availability,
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
