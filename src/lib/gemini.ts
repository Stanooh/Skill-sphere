import { GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai';

const PER_MODEL_TIMEOUT_MS = 25_000;
const GENERATION_BUDGET_MS = 42_000;

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: PER_MODEL_TIMEOUT_MS },
  });
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
}

function getFallbackModels(): string[] {
  const primary = getGeminiModel();
  const candidates = [primary, 'gemini-3.6-flash'];
  return Array.from(new Set(candidates.filter(Boolean)));
}

function getErrorDetails(error: unknown): {
  status?: number;
  code?: string;
  name?: string;
  message: string;
} {
  if (!error || typeof error !== 'object') {
    return { message: typeof error === 'string' ? error : '' };
  }

  const fields = error as {
    status?: unknown;
    code?: unknown;
    name?: unknown;
    message?: unknown;
  };
  const statusValue = Number(fields.status ?? fields.code);
  const code = typeof fields.code === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(fields.code)
    ? fields.code
    : undefined;
  const name = typeof fields.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(fields.name)
    ? fields.name
    : undefined;
  return {
    status: Number.isInteger(statusValue) ? statusValue : undefined,
    code,
    name,
    message: typeof fields.message === 'string' ? fields.message : '',
  };
}

function isRetryableError(error: unknown): boolean {
  const { status, name, message } = getErrorDetails(error);
  if (status === 404 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (status !== undefined) return false;
  return name === 'AbortError' || name === 'TimeoutError'
    || /ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|network error|fetch failed|timed?\s*out|deadline/i.test(message);
}

export async function generateContentWithFallback(
  ai: GoogleGenAI,
  params: Omit<GenerateContentParameters, 'model'>,
  signal?: AbortSignal
): Promise<{ response: GenerateContentResponse; modelUsed: string }> {
  const models = getFallbackModels();
  const deadline = Date.now() + GENERATION_BUDGET_MS;
  let lastError: unknown;

  for (const model of models) {
    if (signal?.aborted) throw signal.reason ?? new Error('AI request cancelled.');
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('AI generation timed out.');
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', abortFromCaller, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.min(remaining, PER_MODEL_TIMEOUT_MS));
    try {
      const response = await ai.models.generateContent({
        ...params,
        model,
        config: {
          ...params.config,
          abortSignal: controller.signal,
        },
      });
      return { response, modelUsed: model };
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      lastError = timedOut ? Object.assign(new Error('AI request timed out.'), { name: 'TimeoutError' }) : error;
      if (!isRetryableError(lastError)) {
        throw error;
      }
      const { status, code, name } = getErrorDetails(lastError);
      console.warn('[gemini] model attempt failed; trying fallback', {
        model: model === getGeminiModel() ? 'configured' : 'fallback',
        status: status ?? null,
        code: code ?? null,
        errorType: name ?? 'ProviderError',
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  throw lastError;
}

export function parseGeminiJson(rawText: string): unknown {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(unfenced);
}

export function geminiErrorMessage(error: unknown): string {
  const { status, message } = getErrorDetails(error);
  if (status === 429 || /429|quota|resource exhausted/i.test(message)) {
    return 'Gemini usage limits have been reached. Please retry later.';
  }
  if (status === 500 || status === 502 || status === 503 || /503|unavailable|overloaded|high demand/i.test(message)) {
    return 'The AI model is temporarily busy. Please try again in a moment.';
  }
  if (status === 504 || /504|deadline|abort|timed?\s*out/i.test(message)) {
    return 'The AI service took too long to respond. Please try again.';
  }
  if (status === 401 || status === 403 || status === 404 || /401|403|404|api key|permission|not found/i.test(message)) {
    return 'The AI service is not currently available. Please contact support.';
  }
  return 'The AI service could not complete your request. Please try again.';
}
