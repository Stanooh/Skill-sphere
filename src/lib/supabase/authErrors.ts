import type { AuthError } from '@supabase/supabase-js';
import { getErrorMessage, isNetworkError, NETWORK_ERROR_MESSAGE } from '@/lib/network';

export function getAuthErrorMessage(error: AuthError | null, fallback: string): string {
  if (isNetworkError(error)) return NETWORK_ERROR_MESSAGE;
  if (!error) return fallback;
  if (/^(?:invalid api key|no api key found)/i.test(error.message)) {
    return 'SkillSphere could not connect to its account service. Please contact support.';
  }
  if (/database error (?:saving|creating) new user/i.test(error.message)) {
    return 'Your account profile could not be created. Please try again or contact support.';
  }
  if (/error sending (?:a )?(?:confirmation|verification) email/i.test(error.message)) {
    return 'Your account was created, but the confirmation email could not be sent. Please request a new email.';
  }

  switch (error.code) {
    case 'invalid_credentials':
      return 'Invalid email or password.';
    case 'email_not_confirmed':
      return 'Please verify your email address before signing in.';
    case 'email_exists':
    case 'user_already_exists':
      return 'This email already has an account. Please sign in or reset your password.';
    case 'over_email_send_rate_limit':
      return 'Too many emails have been requested. Please wait before trying again.';
    case 'over_request_rate_limit':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'signup_disabled':
      return 'New account registration is temporarily unavailable. Please try again later.';
    case 'email_address_invalid':
      return 'Please enter a valid email address.';
    case 'email_address_not_authorized':
      return 'The account service cannot send email to this address. Please contact support.';
    case 'otp_expired':
    case 'flow_state_expired':
    case 'flow_state_not_found':
    case 'bad_code_verifier':
      return 'This link is invalid or has expired. Please request a new one.';
    default:
      if (error.status === 429) return 'Too many attempts. Please wait a moment and try again.';
      return error.status && error.status >= 500 ? fallback : getErrorMessage(error, fallback);
  }
}
