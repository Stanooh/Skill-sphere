BEGIN;

ALTER TABLE public.course_enquiries
  ADD COLUMN IF NOT EXISTS conversation_id uuid
  REFERENCES public.conversations(id) ON DELETE SET NULL;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS course_enquiry_id uuid
  REFERENCES public.course_enquiries(id) ON DELETE SET NULL;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS course_enquiry_intro boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS course_enquiries_conversation_created_idx
  ON public.course_enquiries (conversation_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS messages_course_enquiry_unique_idx
  ON public.messages (course_enquiry_id)
  WHERE course_enquiry_id IS NOT NULL AND course_enquiry_intro;

CREATE OR REPLACE FUNCTION public.notify_course_enquiry_participants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_conversation_id uuid;
  v_learner_name text;
  v_preview text;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF NULLIF(btrim(NEW.message), '') IS NOT NULL THEN
        SELECT conversation_id
          INTO v_conversation_id
        FROM public.course_enquiries
        WHERE id = NEW.id;

        IF v_conversation_id IS NOT NULL THEN
          SELECT COALESCE(NULLIF(trim(full_name), ''), split_part(email, '@', 1), 'A learner')
            INTO v_learner_name
          FROM public.profiles
          WHERE id = NEW.learner_id;

          v_preview := left(regexp_replace(NEW.message, '\s+', ' ', 'g'), 100);
          IF length(NEW.message) > 100 THEN
            v_preview := v_preview || '...';
          END IF;

          INSERT INTO public.notifications (
            user_id, notification_type, title, message, related_entity_id, event_key, read
          )
          VALUES (
            NEW.mentor_id,
            'message_received',
            'New course enquiry from ' || COALESCE(v_learner_name, 'a learner'),
            v_preview,
            v_conversation_id,
            'course-enquiry-message:' || NEW.id::text,
            false
          )
          ON CONFLICT (user_id, event_key) DO NOTHING;
        ELSE
          INSERT INTO public.notifications (
            user_id, notification_type, title, message, related_entity_id, event_key, read
          )
          VALUES (
            NEW.mentor_id,
            'course_enquiry',
            'New course enquiry',
            'A learner enquired about "' || NEW.course_title_snapshot || '".',
            NEW.id,
            'course-enquiry:' || NEW.id::text,
            false
          )
          ON CONFLICT (user_id, event_key) DO NOTHING;
        END IF;
      ELSE
        INSERT INTO public.notifications (
          user_id, notification_type, title, message, related_entity_id, event_key, read
        )
        VALUES (
          NEW.mentor_id,
          'course_enquiry',
          'New course enquiry',
          'A learner enquired about "' || NEW.course_title_snapshot || '".',
          NEW.id,
          'course-enquiry:' || NEW.id::text,
          false
        )
        ON CONFLICT (user_id, event_key) DO NOTHING;
      END IF;
    ELSIF NEW.status = 'responded'
      AND (OLD.status IS DISTINCT FROM NEW.status OR OLD.mentor_response IS DISTINCT FROM NEW.mentor_response)
      AND NOT EXISTS (
        SELECT 1
        FROM public.messages AS message
        WHERE message.course_enquiry_id = NEW.id
          AND message.sender_id = NEW.mentor_id
          AND message.content = NEW.mentor_response
          AND NOT message.course_enquiry_intro
      ) THEN
      INSERT INTO public.notifications (
        user_id, notification_type, title, message, related_entity_id, event_key, read
      )
      VALUES (
        NEW.learner_id,
        'course_enquiry_response',
        'Course enquiry response',
        'The mentor responded to your enquiry about "' || NEW.course_title_snapshot || '".',
        NEW.id,
        'course-enquiry-response:' || NEW.id::text || ':' || NEW.updated_at::text,
        false
      )
      ON CONFLICT (user_id, event_key) DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Course enquiry notification failed for enquiry % (SQLSTATE %): %',
      NEW.id, SQLSTATE, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_on_new_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_learner_id  uuid;
  v_mentor_id   uuid;
  v_recipient   uuid;
  v_sender_name text;
  v_preview     text;
BEGIN
  IF NEW.course_enquiry_intro THEN
    RETURN NEW;
  END IF;

  SELECT learner_id, mentor_id
    INTO v_learner_id, v_mentor_id
  FROM public.conversations
  WHERE id = NEW.conversation_id;

  IF v_learner_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.sender_id = v_learner_id THEN
    v_recipient := v_mentor_id;
  ELSIF NEW.sender_id = v_mentor_id THEN
    v_recipient := v_learner_id;
  ELSE
    RETURN NEW;
  END IF;

  IF v_recipient IS NULL OR v_recipient = NEW.sender_id THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(trim(full_name), ''), split_part(email, '@', 1), 'Someone')
    INTO v_sender_name
  FROM public.profiles
  WHERE id = NEW.sender_id;

  v_preview := left(regexp_replace(COALESCE(NEW.content, ''), '\s+', ' ', 'g'), 100);
  IF length(COALESCE(NEW.content, '')) > 100 THEN
    v_preview := v_preview || '...';
  END IF;

  INSERT INTO public.notifications (
    user_id,
    notification_type,
    title,
    message,
    related_entity_id,
    event_key,
    read
  )
  VALUES (
    v_recipient,
    'message_received',
    'New message from ' || COALESCE(v_sender_name, 'User'),
    v_preview,
    NEW.conversation_id,
    'msg:' || NEW.id::text,
    false
  )
  ON CONFLICT (user_id, event_key) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_course_enquiry_conversation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_conversation_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL
    OR NEW.learner_id <> (SELECT auth.uid())
    OR NEW.learner_id = NEW.mentor_id
    OR NEW.course_id IS NULL THEN
    RAISE EXCEPTION 'Invalid course enquiry conversation participants.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.conversations (learner_id, mentor_id, last_message_at)
  VALUES (NEW.learner_id, NEW.mentor_id, NEW.created_at)
  ON CONFLICT ON CONSTRAINT conversations_learner_mentor_unique DO NOTHING;

  SELECT id
    INTO STRICT v_conversation_id
  FROM public.conversations
  WHERE learner_id = NEW.learner_id
    AND mentor_id = NEW.mentor_id;

  UPDATE public.course_enquiries
     SET conversation_id = v_conversation_id
   WHERE id = NEW.id;

  IF NULLIF(btrim(NEW.message), '') IS NOT NULL THEN
    INSERT INTO public.messages (
      conversation_id,
      sender_id,
      content,
      course_enquiry_id,
      course_enquiry_intro
    )
    VALUES (
      v_conversation_id,
      NEW.learner_id,
      btrim(NEW.message),
      NEW.id,
      true
    )
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.create_course_enquiry_conversation()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.associate_course_enquiry_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_learner_id uuid;
  v_mentor_id uuid;
BEGIN
  IF NEW.course_enquiry_intro THEN
    RETURN NEW;
  END IF;

  IF NEW.sender_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    NEW.course_enquiry_id := NULL;
    RETURN NEW;
  END IF;

  SELECT learner_id, mentor_id
    INTO v_learner_id, v_mentor_id
  FROM public.conversations
  WHERE id = NEW.conversation_id;

  IF v_learner_id IS NULL
    OR v_mentor_id IS NULL
    OR NEW.sender_id NOT IN (v_learner_id, v_mentor_id) THEN
    NEW.course_enquiry_id := NULL;
    RETURN NEW;
  END IF;

  SELECT latest.id
    INTO NEW.course_enquiry_id
  FROM (
    SELECT id, status
    FROM public.course_enquiries
    WHERE conversation_id = NEW.conversation_id
    ORDER BY created_at DESC
    LIMIT 1
  ) AS latest
  WHERE latest.status IN ('new', 'responded');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.associate_course_enquiry_message()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_course_enquiry_from_chat_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mentor_id uuid;
BEGIN
  IF NEW.course_enquiry_id IS NULL
    OR NEW.course_enquiry_intro
    OR char_length(NEW.content) > 2000 THEN
    RETURN NEW;
  END IF;

  SELECT mentor_id
    INTO v_mentor_id
  FROM public.conversations
  WHERE id = NEW.conversation_id;

  IF NEW.sender_id = v_mentor_id THEN
    UPDATE public.course_enquiries
       SET mentor_response = NEW.content,
           status = 'responded'
     WHERE id = NEW.course_enquiry_id
       AND mentor_id = NEW.sender_id
       AND public.is_approved_mentor(NEW.sender_id)
       AND status IN ('new', 'responded');
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.update_course_enquiry_from_chat_reply()
  FROM PUBLIC, anon, authenticated;

INSERT INTO public.conversations (learner_id, mentor_id, last_message_at)
SELECT learner_id, mentor_id, max(created_at)
FROM public.course_enquiries
GROUP BY learner_id, mentor_id
ON CONFLICT ON CONSTRAINT conversations_learner_mentor_unique DO NOTHING;

UPDATE public.course_enquiries AS enquiry
   SET conversation_id = conversation.id
  FROM public.conversations AS conversation
 WHERE enquiry.conversation_id IS NULL
   AND conversation.learner_id = enquiry.learner_id
   AND conversation.mentor_id = enquiry.mentor_id;

INSERT INTO public.messages (
  conversation_id,
  sender_id,
  content,
  created_at,
  read_at,
  course_enquiry_id,
  course_enquiry_intro
)
SELECT
  enquiry.conversation_id,
  enquiry.learner_id,
  btrim(enquiry.message),
  enquiry.created_at,
  CASE
    WHEN enquiry.status IN ('responded', 'closed') THEN enquiry.updated_at
    ELSE NULL
  END,
  enquiry.id,
  true
FROM public.course_enquiries AS enquiry
WHERE enquiry.conversation_id IS NOT NULL
  AND NULLIF(btrim(enquiry.message), '') IS NOT NULL
ON CONFLICT DO NOTHING;

UPDATE public.conversations AS conversation
   SET last_message_at = latest.last_message_at
  FROM (
    SELECT conversation_id, max(created_at) AS last_message_at
    FROM public.messages
    GROUP BY conversation_id
  ) AS latest
 WHERE latest.conversation_id = conversation.id
   AND (conversation.last_message_at IS NULL
     OR conversation.last_message_at < latest.last_message_at);

DROP TRIGGER IF EXISTS a_course_enquiry_create_conversation
  ON public.course_enquiries;
CREATE TRIGGER a_course_enquiry_create_conversation
  AFTER INSERT ON public.course_enquiries
  FOR EACH ROW
  EXECUTE FUNCTION public.create_course_enquiry_conversation();

DROP TRIGGER IF EXISTS a_associate_course_enquiry_message
  ON public.messages;
CREATE TRIGGER a_associate_course_enquiry_message
  BEFORE INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.associate_course_enquiry_message();

DROP TRIGGER IF EXISTS z_update_course_enquiry_from_chat_reply
  ON public.messages;
CREATE TRIGGER z_update_course_enquiry_from_chat_reply
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.update_course_enquiry_from_chat_reply();

COMMIT;
