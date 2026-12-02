BEGIN;

-- Learners own their publication preference. The admin screen only revokes visibility.
DROP POLICY IF EXISTS "Admins can update learner profiles" ON public.learner_profiles;
ALTER FUNCTION public.admin_revoke_talent_visibility(uuid) SECURITY DEFINER;
ALTER FUNCTION public.admin_revoke_talent_visibility(uuid) SET search_path = '';
REVOKE ALL ON FUNCTION public.admin_revoke_talent_visibility(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_talent_visibility(uuid) TO authenticated;

-- Attribute a moderation decision to the administrator and notify both participants.
-- Keep the existing notification types and event keys used by the clients.
CREATE OR REPLACE FUNCTION public.notify_on_session_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  recipients uuid[];
  actor_name text;
  kind text;
  heading text;
  body text;
  event_prefix text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' OR NEW.status = 'cancelled' THEN
    SELECT coalesce(nullif(trim(full_name), ''), split_part(email, '@', 1), 'A learner')
      INTO actor_name FROM public.profiles WHERE id = NEW.learner_id;
    recipients := ARRAY[NEW.mentor_id];
  ELSE
    SELECT coalesce(nullif(trim(full_name), ''), split_part(email, '@', 1), 'Your mentor')
      INTO actor_name FROM public.profiles WHERE id = NEW.mentor_id;
    recipients := ARRAY[NEW.learner_id];
  END IF;

  IF TG_OP = 'INSERT' THEN
    kind := 'mentorship_request';
    heading := 'New Mentorship Request';
    body := format('%s requested a session: "%s".', coalesce(actor_name, 'A learner'), NEW.title);
    event_prefix := 'session_req:';
  ELSE
    CASE NEW.status
      WHEN 'accepted' THEN
        kind := 'session_accepted';
        heading := 'Mentorship Request Accepted';
        body := format('%s accepted your mentorship request "%s".', coalesce(actor_name, 'Your mentor'), NEW.title);
        event_prefix := 'session_acc:';
      WHEN 'declined' THEN
        kind := 'session_declined';
        heading := 'Mentorship Request Declined';
        body := format('%s declined your mentorship request "%s".', coalesce(actor_name, 'Your mentor'), NEW.title);
        event_prefix := 'session_dec:';
      WHEN 'completed' THEN
        kind := 'session_completed';
        heading := 'Mentorship Session Completed';
        body := format('Your session "%s" with %s was marked completed.', NEW.title, coalesce(actor_name, 'your mentor'));
        event_prefix := 'session_comp:';
      WHEN 'cancelled' THEN
        kind := 'session_cancelled';
        heading := 'Mentorship Request Cancelled';
        event_prefix := 'session_can:';
        IF public.is_admin() THEN
          recipients := ARRAY[NEW.learner_id, NEW.mentor_id];
          body := format('An administrator cancelled the mentorship request "%s".', NEW.title);
        ELSE
          body := format('%s cancelled the mentorship request "%s".', coalesce(actor_name, 'A learner'), NEW.title);
        END IF;
      ELSE RETURN NEW;
    END CASE;
  END IF;

  INSERT INTO public.notifications(user_id, notification_type, title, message, related_entity_id, event_key, read)
    SELECT recipient, kind, heading, body, NEW.id, event_prefix || NEW.id::text, false
    FROM unnest(recipients) AS recipient
    ON CONFLICT (user_id, event_key) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_on_session_change() FROM PUBLIC, anon, authenticated;

COMMIT;
