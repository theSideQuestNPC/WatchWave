import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useActiveProfile } from "@/lib/profileDb";
import { animateThumbsAvatarUrl } from "@/lib/profileAvatarOptions";
import { storage, useLocalSync } from "@/lib/storage";
import { Row } from "@/components/Row";
import { getAllTitleStates, type WatchStatus } from "@/lib/titleState";
import type { MediaItem } from "@/lib/api";
import {
  Edit3,
  History,
  ListVideo,
  Popcorn,
  Film,
  Ghost,
  Cat,
  Bird,
  Rocket,
  Skull,
  Gamepad2,
  Bot,
  Rabbit,
  Crown,
  Bone,
  Sparkles,
  Music,
  Flame,
  Star,
} from "lucide-react";

export const Route = createFileRoute("/my-space")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "MySpace — WatchWave" },
      {
        name: "description",
        content: "Your watch statuses, My List and recently watched titles on WatchWave.",
      },
      { property: "og:title", content: "MySpace — WatchWave" },
      { property: "og:description", content: "Your watch statuses, My List and recently watched titles on WatchWave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MySpacePage,
});

const AVATAR_ICONS: Record<string, typeof Ghost> = {
  popcorn: Popcorn,
  film: Film,
  ghost: Ghost,
  cat: Cat,
  bird: Bird,
  rocket: Rocket,
  skull: Skull,
  gamepad: Gamepad2,
  bot: Bot,
  rabbit: Rabbit,
  crown: Crown,
  bone: Bone,
  sparkles: Sparkles,
  music: Music,
  flame: Flame,
  star: Star,
};

function ProfileAvatar({ avatar }: { avatar?: string }) {
  if (avatar && avatar.startsWith("img:")) {
    return (
      <img
        src={animateThumbsAvatarUrl(avatar.slice(4))}
        alt=""
        className="absolute inset-0 w-full h-full object-cover"
      />
    );
  }
  if (avatar && !AVATAR_ICONS[avatar])
    return <span className="text-6xl md:text-7xl">{avatar}</span>;
  const Icon = AVATAR_ICONS[avatar || "popcorn"] || Popcorn;
  return <Icon size={64} strokeWidth={1.6} className="text-white" />;
}

function MySpacePage() {
  const active = useActiveProfile();
  const list = useLocalSync(() => storage.getList());
  const history = useLocalSync(() => storage.getHistory());
  const states = useLocalSync(() => getAllTitleStates().sort((a, b) => b.updatedAt - a.updatedAt));
  const displayName = active?.name || "You";
  const statusItems = useMemo(() => {
    const items: Record<WatchStatus, MediaItem[]> = {
      watching: [],
      paused: [],
      dropped: [],
      watched: [],
    };
    for (const state of states) {
      if (state.watchStatus) {
        items[state.watchStatus].push({
          id: state.id,
          type: state.type,
          title: state.title,
          overview: state.overview ?? "",
          poster: state.poster ?? "",
          backdrop: state.backdrop ?? "",
          year: state.year,
          rating: state.rating,
        });
      }
    }
    return items;
  }, [states]);
  const hasContent =
    statusItems.watching.length > 0 ||
    list.length > 0 ||
    statusItems.watched.length > 0 ||
    statusItems.paused.length > 0 ||
    statusItems.dropped.length > 0 ||
    history.length > 0;

  return (
    <div className="min-h-screen pt-24 pb-16 px-4 md:px-12">
      <div className="max-w-6xl mx-auto">
        <section className="flex flex-col md:flex-row items-center md:items-end gap-6 pb-8 border-b border-white/10">
          <div className="relative overflow-hidden w-32 h-32 md:w-40 md:h-40 rounded-full bg-gradient-to-br from-[var(--brand)] to-[var(--prime)] grid place-items-center shadow-2xl">
            <ProfileAvatar avatar={active?.avatar} />
          </div>
          <div className="flex-1 text-center md:text-left">
            <p className="text-xs tracking-widest text-white/50 mb-1">MySpace</p>
            <h1 className="text-4xl md:text-5xl font-display font-bold tracking-wide">
              {displayName}
            </h1>
            <Link
              to="/profiles"
              className="mt-3 inline-flex items-center gap-1 text-sm bg-white/10 hover:bg-white/20 px-3 py-1.5 rounded"
            >
              <Edit3 size={14} /> Edit profile
            </Link>
          </div>
        </section>

        {statusItems.watching.length > 0 && (
          <section className="mt-2">
            <h2 className="pf-shelf-title mb-4">Watching</h2>
            <Row title="" items={statusItems.watching} big />
          </section>
        )}

        {list.length > 0 && (
          <section className="mt-10">
            <h2 className="pf-shelf-title mb-4 flex items-center gap-2">
              <ListVideo size={20} /> My List
            </h2>
            <Row title="" items={list} big />
          </section>
        )}

        {statusItems.watched.length > 0 && (
          <section className="mt-10">
            <h2 className="pf-shelf-title mb-4">Watched</h2>
            <Row title="" items={statusItems.watched} big />
          </section>
        )}

        {statusItems.paused.length > 0 && (
          <section className="mt-10">
            <h2 className="pf-shelf-title mb-4">Paused</h2>
            <Row title="" items={statusItems.paused} big />
          </section>
        )}

        {statusItems.dropped.length > 0 && (
          <section className="mt-10">
            <h2 className="pf-shelf-title mb-4">Dropped</h2>
            <Row title="" items={statusItems.dropped} big />
          </section>
        )}

        {history.length > 0 && (
          <section className="mt-10">
            <h2 className="pf-shelf-title mb-4 flex items-center gap-2">
              <History size={20} /> Recently Watched
            </h2>
            <Row title="" items={history} big />
          </section>
        )}

        {!hasContent && (
          <div className="mt-16 text-center text-white">
            <p className="text-lg">Nothing watched yet.</p>
            <Link
              to="/"
              className="inline-block mt-4 bg-white text-black px-6 py-2.5 rounded font-semibold hover:bg-white/85"
            >
              Browse titles
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
