import { createFileRoute, Link } from "@tanstack/react-router";
import { LogIn } from "lucide-react";
import { Row } from "@/components/Row";
import { useAuth } from "@/lib/authContext";
import { useAllTitles, type TitleState, type WatchStatus } from "@/lib/titleState";
import type { MediaItem } from "@/lib/api";

export const Route = createFileRoute("/my-list")({
  component: MyList,
  head: () => ({ meta: [{ title: "My List — WatchWave" },
      { name: "description", content: "View titles saved to your WatchWave My List." },
      { property: "og:title", content: "My List — WatchWave" },
      { property: "og:description", content: "View titles saved to your WatchWave My List." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
});

function toItem(title: TitleState): MediaItem {
  return {
    id: title.id,
    type: title.type,
    title: title.title,
    overview: title.overview ?? "",
    poster: title.poster ?? "",
    backdrop: title.backdrop ?? "",
    year: title.year,
    rating: title.rating,
  };
}

function MyList() {
  const all = useAllTitles();
  const { user } = useAuth();

  const byStatus = (status: WatchStatus) =>
    all
      .filter((title) => title.watchStatus === status)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(toItem);
  const watching = byStatus("watching");
  const paused = byStatus("paused");
  const dropped = byStatus("dropped");
  const watched = byStatus("watched");
  const watchlist = all
    .filter((title) => title.inWatchlist)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(toItem);
  const hasTitles =
    watching.length > 0 ||
    watchlist.length > 0 ||
    watched.length > 0 ||
    paused.length > 0 ||
    dropped.length > 0;

  return (
    <div className="ww-page-enter min-h-screen px-4 pt-24 md:px-12">
      <h1 className="mb-2 text-4xl font-display font-bold md:text-5xl">My List</h1>

      {user?.isGuest && (
        <p className="mb-6 text-sm text-amber-300">
          Guest mode — your list is saved on this device only.{" "}
          <Link
            to="/auth"
            className="rounded font-semibold text-white underline focus-visible:ring-4 focus-visible:ring-white"
          >
            Sign in to sync
          </Link>
          .
        </p>
      )}

      {hasTitles ? (
        <div className="pb-16">
          {watching.length > 0 && <Row title="Watching Now" items={watching} big />}
          {watchlist.length > 0 && <Row title="My List" items={watchlist} big />}
          {watched.length > 0 && <Row title="Watched" items={watched} big />}
          {paused.length > 0 && <Row title="Paused" items={paused} big />}
          {dropped.length > 0 && <Row title="Dropped" items={dropped} big />}
        </div>
      ) : (
        <div className="py-24 text-center text-white">
          <p className="mb-3 text-2xl font-display font-bold text-white md:text-3xl">
            Nothing here yet
          </p>
          <p className="mx-auto mb-6 max-w-md text-white">
            {user?.isGuest
              ? "Sign in to save titles to your list and sync across devices."
              : "Titles you add to My List or mark with a watch status will appear here."}
          </p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              to="/"
              className="rounded bg-white px-6 py-2.5 font-semibold text-black hover:bg-white/85 focus-visible:ring-4 focus-visible:ring-white"
            >
              Browse Titles
            </Link>
            {user?.isGuest && (
              <Link
                to="/auth"
                className="inline-flex items-center justify-center gap-2 rounded bg-[var(--brand)] px-6 py-2.5 font-semibold text-white hover:brightness-110 focus-visible:ring-4 focus-visible:ring-white"
              >
                <LogIn size={16} /> Sign in / Sign up
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
