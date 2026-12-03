import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';

export function DashboardLoadingState() {
  return (
    <div className="flex min-h-[320px] items-center justify-center p-6">
      <Loader2 className="h-8 w-8 animate-spin text-gold-300" aria-label="Loading" />
    </div>
  );
}

export function DashboardErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="mx-4 my-8 rounded-xl border border-bear/25 bg-bear/5 p-8 text-center sm:mx-6 lg:mx-8">
      <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-bear" />
      <h2 className="text-base font-semibold text-ink">We couldn’t load this data</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft/60">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 inline-flex items-center gap-2 rounded-lg border border-gold-500/40 px-4 py-2 text-sm font-semibold text-gold-300 transition-colors hover:bg-gold-500/10"
      >
        <RefreshCw className="h-4 w-4" />
        Try again
      </button>
    </div>
  );
}