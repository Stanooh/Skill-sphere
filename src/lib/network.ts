export const NETWORK_ERROR_MESSAGE = 'Please connect to the internet and try again.';
export const NETWORK_ERROR_EVENT = 'skillsphere:network-error';

const DEFAULT_TIMEOUT_MS = 30_000;
const gatewayStatuses = [502, 503, 504];
const connectionCodes = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'EPIPE', 'ENETDOWN', 'ENETUNREACH',
  'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET',
]);
const connectionMessage = /^(?:(?:TypeError|FetchError|NetworkError|TimeoutError):\s*)*(?:failed to fetch|fetch failed|load failed|network request failed|network error|networkerror when attempting to fetch resource|the network connection was lost|the operation was aborted due to timeout|the operation timed out|terminated)\.?$/i;

type ErrorFields = {
  name?: string;
  message?: string;
  code?: string | number;
  status?: number;
  cause?: unknown;
  originalError?: unknown;
};

function errorFields(error: unknown): ErrorFields {
  if (typeof error === 'string') return { message: error };
  return error && typeof error === 'object' ? error as ErrorFields : {};
}

export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super(NETWORK_ERROR_MESSAGE, { cause });
    this.name = 'NetworkError';
  }
}

export function isNetworkError(error: unknown): boolean {
  if (error instanceof NetworkError) return true;
  const { name, message, code, status, cause, originalError } = errorFields(error);
  if (name === 'AbortError' || code === 'ABORT_ERR') return false;
  if (name === 'TimeoutError' || connectionCodes.has(String(code))) return true;
  if (code || (status && status >= 400)) {
    return name === 'AuthRetryableFetchError' && gatewayStatuses.includes(status ?? 0)
      && /^(?:bad gateway|service unavailable|gateway timeout|HTTP 50[234])$/i.test(message ?? '');
  }
  const reason = errorFields(cause ?? originalError);
  const text = typeof message === 'string' ? message.trim() : '';
  return connectionCodes.has(String(reason.code)) || reason.name === 'TimeoutError'
    || text === NETWORK_ERROR_MESSAGE || text === 'NetworkError: ' + NETWORK_ERROR_MESSAGE
    || connectionMessage.test(text)
    || (typeof reason.message === 'string' && connectionMessage.test(reason.message));
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (isNetworkError(error)) return NETWORK_ERROR_MESSAGE;
  const { code, name, message } = errorFields(error);
  if (code === 'PGRST301' || code === 'session_not_found' || name === 'AuthSessionMissingError') {
    return 'Your session has expired. Please sign in again.';
  }
  if (name === 'TypeError' || name === 'SyntaxError' || name === 'AbortError') return fallback;

  const text = typeof message === 'string' ? message.trim() : '';
  if (code === '42501' && /row-level security|permission denied/i.test(text)) {
    return 'You do not have permission to complete this action.';
  }
  if (
    /^[A-Z0-9]{5}$/.test(String(code ?? '')) ||
    /^[A-Z0-9]{5}(?::|\s|$)/.test(text) ||
    /^(?:TypeError|SyntaxError|AbortError|FetchError):|schema cache|violates (?:row-level security|.+ constraint)|permission denied for (?:table|schema|function)|^invalid input syntax|^relation .+ does not exist|\b(?:postgrest|postgres(?:ql)?|supabase|sqlstate|pgrst\d+|stack trace)\b|\b(?:select|insert|update|delete|create|alter|drop)\b[\s\S]{0,100}\b(?:from|into|table|where|set)\b|\bat\s+[\w$.]+\s*\(/i.test(text)
  ) {
    return fallback;
  }
  return text || fallback;
}

export function reportNetworkError(error: unknown): void {
  if (typeof window !== 'undefined' && isNetworkError(error)) {
    queueMicrotask(() => window.dispatchEvent(new Event(NETWORK_ERROR_EVENT)));
  }
}

export function handleRealtimeStatus(status: string, error?: Error): void {
  if (status === 'TIMED_OUT' || (status === 'CHANNEL_ERROR' && typeof navigator !== 'undefined' && navigator.onLine === false)) {
    reportNetworkError(new NetworkError(error));
  } else if (status === 'CHANNEL_ERROR') {
    reportNetworkError(error);
  }
}

function requestSignal(timeout: AbortSignal, callerSignal?: AbortSignal | null): AbortSignal {
  if (!callerSignal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([callerSignal, timeout]);

  const controller = new AbortController();
  for (const signal of [callerSignal, timeout]) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', () => controller.abort(signal.reason), {
      once: true, signal: controller.signal,
    });
  }
  return controller.signal;
}

async function runRequest<T>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
  read: (response: Response, onError: (error: unknown) => never) => T | Promise<T>
): Promise<T> {
  const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : null);
  callerSignal?.throwIfAborted();
  const timeout = AbortSignal.timeout(timeoutMs);
  const onError = (error: unknown): never => {
    const timedOut = timeout.aborted && errorFields(error).name === 'AbortError';
    if (callerSignal?.aborted || (!timedOut && !isNetworkError(error))) throw error;
    const networkError = new NetworkError(error);
    reportNetworkError(networkError);
    throw networkError;
  };
  try {
    if (typeof window !== 'undefined' && navigator.onLine === false) throw new NetworkError();
    const response = await fetch(input, { ...init, signal: requestSignal(timeout, callerSignal) });
    if (gatewayStatuses.includes(response.status) && !response.headers.get('content-type')?.includes('json')) {
      throw new NetworkError();
    }
    return await read(response, onError);
  } catch (error) {
    return onError(error);
  }
}

export function fetchWithNetworkHandling(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return runRequest(input, init, DEFAULT_TIMEOUT_MS, (response, onError) => {
    // Supabase may consume the response after fetch has resolved.
    const text = response.text.bind(response);
    const json = response.json.bind(response);
    const blob = response.blob.bind(response);
    const arrayBuffer = response.arrayBuffer.bind(response);
    response.text = () => text().catch(onError);
    response.json = () => json().catch(onError);
    response.blob = () => blob().catch(onError);
    response.arrayBuffer = () => arrayBuffer().catch(onError);
    return response;
  });
}

export async function requestJson<T>(
  url: string,
  init: RequestInit,
  fallback: string,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<T> {
  return runRequest(url, init, timeoutMs, async (response) => {
    const data: unknown = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
    if (!response.ok || !data || typeof data !== 'object') {
      const error = data && typeof data === 'object' && 'error' in data ? data.error : null;
      throw new Error(getErrorMessage(error, fallback));
    }
    return data as T;
  });
}
