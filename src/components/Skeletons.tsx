import { AlertTriangle, RefreshCw } from "lucide-react";
import { useCardStyle } from "@/lib/cardStyle";

export function CardSkeleton({
  big = false,
  portrait = false,
}: {
  big?: boolean;
  portrait?: boolean;
}) {
  return (
    <div
      className={`shrink-0 ${
        portrait
          ? "w-[130px] md:w-[155px] lg:w-[180px] aspect-[2/3]"
          : big
            ? "w-[250px] md:w-[300px] lg:w-[360px] aspect-video"
            : "w-[180px] md:w-[230px] lg:w-[270px] aspect-video"
      } rounded-[14px] skeleton`}
    />
  );
}

export function RowSkeleton({
  title,
  big = false,
  portrait,
  count = 8,
}: {
  title: string;
  big?: boolean;
  portrait?: boolean;
  count?: number;
}) {
  const { cardStyle } = useCardStyle();
  const usePortrait = portrait ?? cardStyle === "vertical";

  return (
    <section className="mt-8 md:mt-12">
      <h3
        className="px-[4%] mb-2"
        style={{
          fontFamily: '"League Spartan Variable", "Inter Variable", system-ui, sans-serif',
          fontWeight: 500,
          fontSize: "clamp(1.35rem, 2vw, 1.75rem)",
          lineHeight: 1.25,
          letterSpacing: "0.01em",
          color: "#e5e5e5",
        }}
      >
        {title}
      </h3>
      <div className="flex gap-3 px-[4%] pb-2 overflow-hidden">
        {Array.from({ length: count }).map((_, i) => (
          <CardSkeleton key={i} big={big} portrait={usePortrait} />
        ))}
      </div>
    </section>
  );
}

export function EpisodeRowSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading episodes">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex flex-col sm:flex-row items-start gap-4 p-3 animate-pulse">
          <div className="w-full sm:w-56 aspect-video rounded bg-white/[0.07] shrink-0" />
          <div className="flex-1 min-w-0 w-full space-y-2">
            <div className="h-5 w-12 rounded bg-white/10" />
            <div className="h-4 w-3/4 rounded bg-white/[0.07]" />
            <div className="h-3 w-32 rounded bg-white/[0.07]" />
            <div className="h-3 w-full rounded bg-white/[0.07]" />
            <div className="h-3 w-2/3 rounded bg-white/[0.07]" />
          </div>
          <div className="flex gap-2 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/[0.07]" />
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/[0.07]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ErrorMessage({
  title = "Something went wrong",
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="px-[4%] py-6">
      <div className="flex items-start gap-3 rounded-md border border-[var(--brand)]/40 bg-[var(--brand)]/10 p-4">
        <AlertTriangle className="text-[var(--brand)] shrink-0" size={20} />
        <div className="flex-1">
          <p className="font-semibold">{title}</p>
          {message && <p className="text-sm text-white/70 mt-1">{message}</p>}
        </div>
        {onRetry && (
          <button
            onClick={onRetry}
            className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded bg-white/10 hover:bg-white/20"
          >
            <RefreshCw size={14} /> Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function RowState<T>({
  title,
  query,
  big = false,
  render,
}: {
  title: string;
  query: { data?: T[]; isLoading: boolean; isError: boolean; error?: unknown; refetch: () => void };
  big?: boolean;
  render: (items: T[]) => React.ReactNode;
}) {
  if (query.isLoading) return <RowSkeleton title={title} big={big} />;
  if (query.isError) {
    return (
      <section className="mt-8 md:mt-12">
        <h3 className="text-[var(--nf-text-secondary)] text-base md:text-xl font-display font-bold px-[4%] mb-2 tracking-tight">
          {title}
        </h3>
        <ErrorMessage
          title={`Couldn't load "${title}"`}
          message={(query.error as Error)?.message || "The source is temporarily unavailable."}
          onRetry={() => query.refetch()}
        />
      </section>
    );
  }
  return <>{render(query.data ?? [])}</>;
}
