"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from "lucide-react";
import {
  NETWORK_ERROR_EVENT,
  NETWORK_ERROR_MESSAGE,
} from "@/lib/network";
import {
  DEFAULT_TOAST_DURATIONS,
  TOAST_EVENT,
  toast,
  type ToastNotification,
  type ToastOptions,
  type ToastType,
} from "@/lib/toast";

export type { ToastType } from "@/lib/toast";

interface ToastContextValue {
  show: (message: string, type?: ToastType, options?: ToastOptions) => void;
}

interface ActiveToast extends ToastNotification {
  exiting: boolean;
}

interface ToastTimer {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);
const EXIT_ANIMATION_MS = 180;

const toastAppearance: Record<
  ToastType,
  { icon: typeof CheckCircle2; iconClass: string; borderClass: string }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: "text-emerald-300",
    borderClass: "toast-success",
  },
  error: {
    icon: XCircle,
    iconClass: "text-rose-300",
    borderClass: "toast-error",
  },
  warning: {
    icon: AlertTriangle,
    iconClass: "text-amber-300",
    borderClass: "toast-warning",
  },
  info: {
    icon: Info,
    iconClass: "text-brand-300",
    borderClass: "toast-info",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const activeToasts = useRef<ActiveToast[]>([]);
  const timers = useRef(new Map<string, ToastTimer>());
  const exitTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const activeKeys = useRef(new Set<string>());
  const exitingIds = useRef(new Set<string>());

  const finishDismiss = useCallback((id: string, key: string) => {
    const exitTimer = exitTimers.current.get(id);
    if (exitTimer) clearTimeout(exitTimer);
    exitTimers.current.delete(id);
    activeKeys.current.delete(key);
    exitingIds.current.delete(id);
    activeToasts.current = activeToasts.current.filter((item) => item.id !== id);
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const dismiss = useCallback(
    (id: string) => {
      if (exitingIds.current.has(id)) return;
      const active = activeToasts.current.find((item) => item.id === id);
      if (!active) return;

      exitingIds.current.add(id);
      activeToasts.current = activeToasts.current.map((item) =>
        item.id === id ? { ...item, exiting: true } : item,
      );
      const timer = timers.current.get(id);
      if (timer?.handle) clearTimeout(timer.handle);
      timers.current.delete(id);
      setToasts((current) =>
        current.map((item) =>
          item.id === id ? { ...item, exiting: true } : item,
        ),
      );
      const key = `${active.type}\u0000${active.message}`;
      exitTimers.current.set(
        id,
        setTimeout(() => finishDismiss(id, key), EXIT_ANIMATION_MS),
      );
    },
    [finishDismiss],
  );

  const startTimer = useCallback(
    (id: string, duration: number) => {
      if (duration <= 0) return;
      const handle = setTimeout(() => dismiss(id), duration);
      timers.current.set(id, {
        handle,
        remaining: duration,
        startedAt: Date.now(),
      });
    },
    [dismiss],
  );

  const pauseTimer = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (!timer?.handle) return;
    clearTimeout(timer.handle);
    timer.remaining = Math.max(0, timer.remaining - (Date.now() - timer.startedAt));
    timer.handle = null;
  }, []);

  const resumeTimer = useCallback(
    (id: string) => {
      const timer = timers.current.get(id);
      if (!timer || timer.handle || exitingIds.current.has(id)) return;
      if (timer.remaining <= 0) {
        dismiss(id);
        return;
      }
      startTimer(id, timer.remaining);
    },
    [dismiss, startTimer],
  );

  useEffect(() => {
    const handleToast = (event: Event) => {
      const notification = (event as CustomEvent<ToastNotification>).detail;
      const key = `${notification.type}\u0000${notification.message}`;
      if (activeKeys.current.has(key)) return;

      activeKeys.current.add(key);
      const activeToast = { ...notification, exiting: false };
      activeToasts.current = [...activeToasts.current, activeToast];
      setToasts((current) => [...current, activeToast]);
      startTimer(
        notification.id,
        notification.duration ?? DEFAULT_TOAST_DURATIONS[notification.type],
      );
    };

    window.addEventListener(TOAST_EVENT, handleToast);
    const handleNetworkFailure = () => toast.error(NETWORK_ERROR_MESSAGE);
    window.addEventListener(NETWORK_ERROR_EVENT, handleNetworkFailure);
    return () => {
      window.removeEventListener(TOAST_EVENT, handleToast);
      window.removeEventListener(NETWORK_ERROR_EVENT, handleNetworkFailure);
    };
  }, [startTimer]);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => {
        if (timer.handle) clearTimeout(timer.handle);
      });
      exitTimers.current.forEach(clearTimeout);
      timers.current.clear();
      exitTimers.current.clear();
    },
    [],
  );

  const show = useCallback(
    (message: string, type: ToastType = "success", options?: ToastOptions) => {
      toast[type](message, options);
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div
        aria-label="Notifications"
        className="fixed left-1/2 top-0 z-[10000] flex w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-3 overflow-y-auto pt-[max(1rem,env(safe-area-inset-top))] pb-2"
        role="region"
        style={{
          maxHeight:
            "calc(100dvh - max(1rem, env(safe-area-inset-top)) - 1rem)",
        }}
      >
        {toasts.map((item) => {
          const appearance = toastAppearance[item.type];
          const Icon = appearance.icon;
          return (
            <div
              key={item.id}
              aria-atomic="true"
              aria-live={
                item.type === "error" || item.type === "warning"
                  ? "assertive"
                  : "polite"
              }
              className={`toast-card ${appearance.borderClass} ${
                item.exiting ? "toast-exit" : "toast-enter"
              }`}
              onBlur={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget) &&
                  !event.currentTarget.matches(":hover")
                ) {
                  resumeTimer(item.id);
                }
              }}
              onFocusCapture={() => pauseTimer(item.id)}
              onMouseEnter={() => pauseTimer(item.id)}
              onMouseLeave={(event) => {
                if (!event.currentTarget.contains(document.activeElement)) {
                  resumeTimer(item.id);
                }
              }}
              role={
                item.type === "error" || item.type === "warning"
                  ? "alert"
                  : "status"
              }
            >
              <Icon
                aria-hidden="true"
                className={`mt-0.5 h-5 w-5 shrink-0 ${appearance.iconClass}`}
              />
              <p className="min-w-0 flex-1 break-words text-sm leading-5 text-ink-700">
                {item.message}
              </p>
              <button
                aria-label="Dismiss notification"
                className="shrink-0 rounded-md p-1 text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                onClick={() => dismiss(item.id)}
                type="button"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}
