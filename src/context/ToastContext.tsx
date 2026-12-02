'use client';

import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { CheckCircle2, XCircle, Info, X } from 'lucide-react';
import { getErrorMessage, NETWORK_ERROR_EVENT, NETWORK_ERROR_MESSAGE } from '@/lib/network';

type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  show: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const networkToast = useRef<string | null>(null);

  const show = useCallback((message: string, type: ToastType = 'success') => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    const text = type === 'error' ? getErrorMessage(message, 'Something went wrong. Please try again.') : message;
    if (type === 'error' && text === NETWORK_ERROR_MESSAGE) {
      if (networkToast.current) return;
      networkToast.current = id;
    }
    setToasts((prev) => [...prev, { id, type, message: text }]);
    setTimeout(() => {
      if (networkToast.current === id) networkToast.current = null;
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  useEffect(() => {
    const handleFailure = () => show(NETWORK_ERROR_MESSAGE, 'error');
    window.addEventListener(NETWORK_ERROR_EVENT, handleFailure);
    return () => window.removeEventListener(NETWORK_ERROR_EVENT, handleFailure);
  }, [show]);

  const remove = useCallback((id: string) => {
    if (networkToast.current === id) networkToast.current = null;
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-3 max-w-sm">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className="flex items-start gap-3 rounded-xl bg-ink-800 border border-ink-200 shadow-card-hover px-4 py-3.5 animate-in slide-in-from-bottom-2"
          >
            {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />}
            {toast.type === 'error' && <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />}
            {toast.type === 'info' && <Info className="w-5 h-5 text-brand shrink-0 mt-0.5" />}
            <p className="text-sm text-ink-700 flex-1">{toast.message}</p>
            <button onClick={() => remove(toast.id)} className="text-ink-300 hover:text-ink-500 shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
