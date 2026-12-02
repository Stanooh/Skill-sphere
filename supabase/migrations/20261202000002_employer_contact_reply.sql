BEGIN;

CREATE TABLE IF NOT EXISTS public.employer_contact_reply_deliveries (
  request_id uuid NOT NULL REFERENCES public.employer_contact_requests(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  reply text NOT NULL,
  message_id uuid UNIQUE REFERENCES public.messages(id) ON DELETE SET NULL,
  PRIMARY KEY (request_id, operation_id)
);
ALTER TABLE public.employer_contact_reply_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employer_contact_reply_deliveries FROM PUBLIC, anon, authenticated;

REVOKE UPDATE, UPDATE (learner_reply, responded_at, conversation_id) ON public.employer_contact_requests
  FROM PUBLIC, anon, authenticated;
GRANT UPDATE (status) ON public.employer_contact_requests TO authenticated;
DROP POLICY IF EXISTS "Learners and admins can update contact request status" ON public.employer_contact_requests;
DROP POLICY IF EXISTS "Learners and admins can close contact requests" ON public.employer_contact_requests;
CREATE POLICY "Learners and admins can close contact requests" ON public.employer_contact_requests
FOR UPDATE TO authenticated
USING (learner_id = (SELECT auth.uid()) OR public.is_admin())
WITH CHECK (status = 'closed' AND (learner_id = (SELECT auth.uid()) OR public.is_admin()));

CREATE OR REPLACE FUNCTION public.reply_to_employer_contact_request(p_request_id uuid, p_reply text, p_operation_id uuid)
RETURNS SETOF public.employer_contact_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  responder_id uuid := auth.uid();
  contact public.employer_contact_requests%ROWTYPE;
  reply_text text := btrim(p_reply);
  saved_reply text;
  thread_id uuid;
  delivered_message_id uuid;
BEGIN
  IF responder_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to reply to this inquiry' USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL OR reply_text IS NULL OR char_length(reply_text) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'A reply of 1 to 5000 characters and an operation ID are required' USING ERRCODE = '22023';
  END IF;

  SELECT c.* INTO contact FROM public.employer_contact_requests c
  WHERE c.id = p_request_id AND c.learner_id = responder_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This inquiry is unavailable' USING ERRCODE = 'P0002';
  END IF;

  SELECT d.reply INTO saved_reply FROM public.employer_contact_reply_deliveries d
  WHERE d.request_id = p_request_id AND d.operation_id = p_operation_id;
  IF FOUND THEN
    IF saved_reply IS DISTINCT FROM reply_text THEN
      RAISE EXCEPTION 'This reply operation was already used for different text' USING ERRCODE = '22023';
    END IF;
    RETURN NEXT contact;
    RETURN;
  END IF;
  IF contact.status = 'closed' THEN
    RAISE EXCEPTION 'This inquiry is no longer open for replies' USING ERRCODE = 'P0002';
  END IF;

  IF contact.sender_user_id IS NOT NULL AND contact.sender_user_id <> responder_id THEN
    INSERT INTO public.conversations (learner_id, mentor_id) VALUES (responder_id, contact.sender_user_id)
    ON CONFLICT ON CONSTRAINT conversations_learner_mentor_unique DO NOTHING RETURNING id INTO thread_id;

    IF thread_id IS NULL THEN
      SELECT c.id INTO STRICT thread_id FROM public.conversations c
      WHERE c.learner_id = responder_id AND c.mentor_id = contact.sender_user_id;
    END IF;

    INSERT INTO public.messages (conversation_id, sender_id, content)
    VALUES (thread_id, responder_id, reply_text) RETURNING id INTO delivered_message_id;
  END IF;

  INSERT INTO public.employer_contact_reply_deliveries (request_id, operation_id, reply, message_id)
  VALUES (p_request_id, p_operation_id, reply_text, delivered_message_id);

  RETURN QUERY
  UPDATE public.employer_contact_requests c SET learner_reply = reply_text, responded_at = clock_timestamp(),
    status = 'responded', conversation_id = thread_id
  WHERE c.id = p_request_id AND c.learner_id = responder_id
  RETURNING c.*;
END;
$$;
REVOKE ALL ON FUNCTION public.reply_to_employer_contact_request(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reply_to_employer_contact_request(uuid, text, uuid) TO authenticated;

COMMIT;
