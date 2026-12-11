import { getErrorMessage } from "@/lib/network";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastOptions {
  duration?: number;
}

export interface ToastNotification {
  id: string;
  type: ToastType;
  message: string;
  duration: number;
}

export const TOAST_EVENT = "skillsphere:toast";
export const DEFAULT_TOAST_DURATIONS: Record<ToastType, number> = {
  success: 5000,
  error: 7000,
  warning: 6000,
  info: 5000,
};

const genericErrorMessage = "Something went wrong. Please try again.";
const internalErrorPattern =
  /\b(?:select|insert|update|delete|create|alter|drop)\b[\s\S]{0,100}\b(?:from|into|table|where|set)\b|\b(?:postgrest|postgres(?:ql)?|supabase|sqlstate|pgrst\d+|schema cache|stack trace|row-level security violation|relation .+ does not exist|violates .+ constraint)\b|\bat\s+[\w$.]+\s*\(/i;

function safeErrorMessage(message: string): string {
  const safe = getErrorMessage(message, genericErrorMessage);
  return !safe || internalErrorPattern.test(safe)
    ? genericErrorMessage
    : safe;
}

function publish(type: ToastType, message: string, options?: ToastOptions): void {
  if (typeof window === "undefined") return;
  const safeMessage = type === "error" ? safeErrorMessage(message) : message.trim();
  if (!safeMessage) return;

  const duration = options?.duration ?? DEFAULT_TOAST_DURATIONS[type];
  const resolvedDuration =
    Number.isFinite(duration) && duration >= 0
      ? duration
      : DEFAULT_TOAST_DURATIONS[type];
  window.dispatchEvent(
    new CustomEvent<ToastNotification>(TOAST_EVENT, {
      detail: {
        id: `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        type,
        message: safeMessage,
        duration: resolvedDuration,
      },
    }),
  );
}

export const toast = {
  success: (message: string, options?: ToastOptions) =>
    publish("success", message, options),
  error: (message: string, options?: ToastOptions) =>
    publish("error", message, options),
  warning: (message: string, options?: ToastOptions) =>
    publish("warning", message, options),
  info: (message: string, options?: ToastOptions) =>
    publish("info", message, options),
};

