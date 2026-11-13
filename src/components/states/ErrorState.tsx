import { AlertTriangle, RefreshCw, Home } from "lucide-react";
import { Link } from "@tanstack/react-router";

interface Props {
  title?: string;
  message?: string;
  onRetry?: () => void;
  failureCount?: number;
  compact?: boolean;
}

export function ErrorState({
  title = "Something went wrong",
  message = "We couldn't load this right now. Please try again.",
  onRetry,
  failureCount = 0,
  compact = false,
}: Props) {
  const showHome = failureCount >= 2;
  return (
    <div
      role="alert"
      className={`${compact ? "py-6" : "py-12"} px-6 flex flex-col items-center justify-center text-center gap-4`}
    >
      <div className="grid place-items-center w-14 h-14 rounded-full bg-[var(--brand)]/15 text-[var(--brand)]">
        <AlertTriangle size={26} />
      </div>
      <div className="max-w-md">
        <p className="text-lg font-bold text-white">{title}</p>
        <p className="text-sm text-white/60 mt-1">{message}</p>
      </div>
      <div className="flex gap-3 flex-wrap justify-center">
        {onRetry && (
          <button
            onClick={onRetry}
            className="inline-flex items-center gap-2 bg-white text-black px-5 py-2.5 rounded font-semibold hover:bg-white/85 focus-visible:ring-4 focus-visible:ring-white"
          >
            <RefreshCw size={16} /> Try Again
          </button>
        )}
        {showHome && (
          <Link
            to="/"
            className="inline-flex items-center gap-2 bg-white/10 text-white px-5 py-2.5 rounded font-semibold hover:bg-white/20 focus-visible:ring-4 focus-visible:ring-white"
          >
            <Home size={16} /> Go Home
          </Link>
        )}
      </div>
    </div>
  );
}
