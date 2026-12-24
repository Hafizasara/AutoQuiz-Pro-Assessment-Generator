import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  title?: string;
  message: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-5 right-5 z-[9999] flex flex-col gap-2.5 max-w-sm sm:max-w-md w-full pointer-events-none px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const isSuccess = toast.type === 'success';
        const isWarning = toast.type === 'warning';
        const isError = toast.type === 'error';
        const isInfo = toast.type === 'info';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto rounded-xl border p-4 shadow-lg flex items-start gap-3 transition-all duration-300 animate-in slide-in-from-top-2 bg-white dark:bg-slate-900 ${
              isSuccess
                ? 'border-emerald-200 dark:border-emerald-800 shadow-emerald-950/10'
                : isWarning
                ? 'border-amber-200 dark:border-amber-800 shadow-amber-950/10'
                : isError
                ? 'border-rose-200 dark:border-rose-800 shadow-rose-950/10'
                : 'border-indigo-200 dark:border-indigo-800 shadow-indigo-950/10'
            }`}
          >
            <div className="shrink-0 mt-0.5">
              {isSuccess && <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
              {isWarning && <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
              {isError && <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />}
              {isInfo && <Info className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />}
            </div>

            <div className="flex-1 min-w-0">
              {toast.title && (
                <div
                  className={`text-xs font-bold mb-0.5 ${
                    isSuccess
                      ? 'text-emerald-900 dark:text-emerald-200'
                      : isWarning
                      ? 'text-amber-900 dark:text-amber-200'
                      : isError
                      ? 'text-rose-900 dark:text-rose-200'
                      : 'text-indigo-900 dark:text-indigo-200'
                  }`}
                >
                  {toast.title}
                </div>
              )}
              <div className="text-xs text-[#0F172A] dark:text-slate-100 font-medium leading-relaxed break-words">
                {toast.message}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-[#94A3B8] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0 -mr-1 -mt-1"
              title="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
