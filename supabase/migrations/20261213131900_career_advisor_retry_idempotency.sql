BEGIN;

ALTER TABLE public.career_messages
  ADD COLUMN IF NOT EXISTS request_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS career_messages_request_idempotency_idx
  ON public.career_messages (user_id, request_id, role)
  WHERE request_id IS NOT NULL;

GRANT INSERT (request_id) ON public.career_messages TO authenticated;

CREATE OR REPLACE FUNCTION public.save_career_exchange(
  p_conversation_id uuid,
  p_question text,
  p_answer text,
  p_request_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  conversation uuid;
  existing_question text;
  current_user_id uuid := auth.uid();
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_request_id IS NULL
     OR p_question IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_question)) = 0
     OR p_answer IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_answer)) = 0 THEN
    RAISE EXCEPTION 'A request ID, question, and answer are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(current_user_id::text || ':' || p_request_id::text, 0)
  );

  SELECT message.conversation_id, message.content
  INTO conversation, existing_question
  FROM public.career_messages AS message
  WHERE message.user_id = current_user_id
    AND message.request_id = p_request_id
    AND message.role = 'user';

  IF FOUND THEN
    IF existing_question IS DISTINCT FROM p_question THEN
      RAISE EXCEPTION 'Request ID was already used for a different question' USING ERRCODE = '22023';
    END IF;
    IF p_conversation_id IS NOT NULL AND p_conversation_id <> conversation THEN
      RAISE EXCEPTION 'Request ID belongs to a different conversation' USING ERRCODE = '22023';
    END IF;
    RETURN conversation;
  END IF;

  IF p_conversation_id IS NULL THEN
    INSERT INTO public.career_conversations (user_id, title)
    VALUES (current_user_id, 'Career conversation')
    RETURNING id INTO conversation;
  ELSE
    UPDATE public.career_conversations
    SET updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_conversation_id AND user_id = current_user_id
    RETURNING id INTO conversation;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  INSERT INTO public.career_messages (conversation_id, user_id, role, content, request_id)
  VALUES
    (conversation, current_user_id, 'user', p_question, p_request_id),
    (conversation, current_user_id, 'assistant', p_answer, p_request_id);

  RETURN conversation;
END;
$$;

REVOKE ALL ON FUNCTION public.save_career_exchange(uuid, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_career_exchange(uuid, text, text, uuid)
  TO authenticated;

COMMIT;
