import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

export interface ToastOptions {
  /** Если задано, в уведомлении есть кнопка «Вернуть». */
  undo?: () => void;
}

type Show = (message: string, options?: ToastOptions) => void;

const ToastContext = createContext<Show>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<({ id: number; message: string } & ToastOptions)[]>([]);
  const counter = useRef(0);
  const close = (id: number) => setToasts((list) => list.filter((t) => t.id !== id));

  const show = useCallback<Show>((message, options) => {
    const id = ++counter.current;
    setToasts((list) => [...list.slice(-3), { id, message, ...options }]);
    setTimeout(() => close(id), options?.undo ? 8000 : 5000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts no-print" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.message}</span>
            {t.undo && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  close(t.id);
                  t.undo!();
                }}
              >
                Вернуть
              </button>
            )}
            <button type="button" className="toast-close" aria-label="Закрыть уведомление" onClick={() => close(t.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
