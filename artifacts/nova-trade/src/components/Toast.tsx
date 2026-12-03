import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

export interface Toast {
  id: number;
  type: ToastType;
  message: string;
}

interface Props {
  toast: Toast;
  onClose: (id: number) => void;
}

export function ToastItem({ toast, onClose }: Props) {
  useEffect(() => {
    const timer = setTimeout(() => onClose(toast.id), 5000);
    return () => clearTimeout(timer);
  }, [toast.id, onClose]);

  const config = {
    success: {
      icon: CheckCircle2,
      color: 'text-bull',
      bg: 'bg-bull/10',
      border: 'border-bull/30',
    },
    error: {
      icon: AlertCircle,
      color: 'text-bear',
      bg: 'bg-bear/10',
      border: 'border-bear/30',
    },
    info: {
      icon: Info,
      color: 'text-gold-300',
      bg: 'bg-gold-500/10',
      border: 'border-gold-500/30',
    },
  }[toast.type];

  const Icon = config.icon;

  return (
    <div
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
      className={`flex items-start gap-3 px-4 py-3 rounded-xl border ${config.bg} ${config.border} backdrop-blur-md shadow-lg animate-[fade-up_0.3s_ease-out] max-w-sm`}
    >
      <Icon className={`w-5 h-5 ${config.color} flex-shrink-0 mt-0.5`} />
      <p className="text-sm text-ink flex-1 leading-relaxed">{toast.message}</p>
      <button
        onClick={() => onClose(toast.id)}
        className="text-ink-soft/40 hover:text-ink transition-colors flex-shrink-0"
        aria-label="Close"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

interface ContainerProps {
  toasts: Toast[];
  onClose: (id: number) => void;
}

export function ToastContainer({ toasts, onClose }: ContainerProps) {
  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem toast={t} onClose={onClose} />
        </div>
      ))}
    </div>
  );
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = (type: ToastType, message: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, message }]);
  };

  const closeToast = (id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return { toasts, addToast, closeToast };
}
