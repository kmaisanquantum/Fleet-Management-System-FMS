import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export type ToastTone = "success" | "error" | "info";

export interface ToastInput {
  title: string;
  message?: string;
  tone?: ToastTone;
  durationMs?: number;
}

interface Toast extends Required<Omit<ToastInput, "durationMs">> {
  id: number;
}

interface ToastContextValue {
  push: (toast: ToastInput) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const TONE_STYLES: Record<ToastTone, string> = {
  success: "border-signal-green/50 bg-base-800",
  error: "border-signal-red/50 bg-base-800",
  info: "border-base-500 bg-base-800",
};

const TONE_DOT: Record<ToastTone, string> = {
  success: "bg-signal-green",
  error: "bg-signal-red",
  info: "bg-amber-400",
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      const toast: Toast = {
        id,
        title: input.title,
        message: input.message ?? "",
        tone: input.tone ?? "info",
      };
      setToasts((current) => [...current.slice(-3), toast]);
      window.setTimeout(() => dismiss(id), input.durationMs ?? 5000);
    },
    [dismiss]
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      push,
      success: (title, message) => push({ title, message, tone: "success" }),
      error: (title, message) => push({ title, message, tone: "error" }),
      info: (title, message) => push({ title, message, tone: "info" }),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border px-4 py-3 shadow-2xl ${TONE_STYLES[toast.tone]}`}
          >
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[toast.tone]}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-ink-100">{toast.title}</div>
              {toast.message && <div className="mt-0.5 text-xs text-ink-400">{toast.message}</div>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="text-ink-500 transition-colors hover:text-ink-100"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}
