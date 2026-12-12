import { mergeGuestDataIntoActiveProfile } from "@/lib/storage";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
// HALLOWEEN
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Plus,
  PencilLine,
  Trash2,
  Check,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowLeft,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  Ghost,
  Cat,
  Bird,
  Rocket,
  Skull,
  Popcorn,
  Film,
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
import { toast } from "sonner";
import {
  profileDb,
  useProfiles,
  setActiveId,
  getActiveId,
  profileHasPin,
  verifyPin,
  setProfilePin,
  MAX_PROFILES,
  markProfilePickedInRuntime,
  type Profile,
} from "@/lib/profileDb";
import { friendlyError } from "@/lib/errors";
import { WatchWaveLogo } from "@/components/WatchWaveLogo";
import { api, type AnimeArtwork, type MediaItem } from "@/lib/api";
import { useQuery } from "@/lib/dataFetch";
import { pickTitleLogoUrl } from "@/lib/titleLogo";
import { useAuth } from "@/lib/authContext";
import {
  animateThumbsAvatarUrl,
  EXTRA_PROFILE_AVATARS,
  thumbsAvatarUrl,
} from "@/lib/profileAvatarOptions";
import { NETFLIX_PROFILE_AVATAR_GROUPS } from "@/lib/netflixProfileAvatars";
import { takePostProfilePath } from "@/lib/postProfileRedirect";
export const Route = createFileRoute("/profiles")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { editActive?: boolean; editAvatar?: boolean; returnToSettings?: boolean } => ({
    editActive: search.editActive === true || search.editActive === "true",
    editAvatar: search.editAvatar === true || search.editAvatar === "true",
    returnToSettings: search.returnToSettings === true || search.returnToSettings === "true",
  }),
  head: () => ({
    meta: [
      { title: "Who's Watching? — WatchWave" },
      { name: "description", content: "Select or create a WatchWave profile." },
      { property: "og:title", content: "Who's Watching? — WatchWave" },
      { property: "og:description", content: "Select or create a WatchWave profile." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProfilesPage,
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
function renderAvatar(key: string | undefined, size = 44, zoomed = false) {
  if (key && key.startsWith("img:")) {
    const url = animateThumbsAvatarUrl(key.slice(4));
    return (
      <img
        src={url}
        alt=""
        className={`absolute inset-0 h-full w-full scale-[1.12] object-cover transition-transform duration-150 group-hover:scale-[1.24] ${zoomed ? "!scale-[1.28]" : ""}`}
      />
    );
  }
  const Icon = AVATAR_ICONS[key || "popcorn"] || Popcorn;
  return <Icon size={size} strokeWidth={1.75} className="text-white" />;
}
function ProfilesPage() {
  const profiles = useProfiles();
  const navigate = useNavigate();
  const { editActive, editAvatar, returnToSettings } = Route.useSearch();
  const { user, logout } = useAuth();
  const isGuest = !!user?.isGuest;
  const [manage, setManage] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [startOnAvatarPicker, setStartOnAvatarPicker] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pinFor, setPinFor] = useState<Profile | null>(null);
  const [pinPurpose, setPinPurpose] = useState<"select" | "manage-access" | "edit">("select");
  const [managementUnlockedProfiles, setManagementUnlockedProfiles] = useState<Set<string>>(
    () => new Set(),
  );
  const [confirmDelete, setConfirmDelete] = useState<Profile | null>(null);
  const [hydrateError, setHydrateError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [heroPool, setHeroPool] = useState<MediaItem[]>([]);
  useEffect(() => {
    let alive = true;
    Promise.all([
      api.trending("week").catch(() => [] as MediaItem[]),
      api.heroAnime().catch(() => [] as MediaItem[]),
    ]).then(([trend, anime]) => {
      if (!alive) return;
      const pool = [...trend, ...anime].filter((i) => !!i.backdrop);
      setHeroPool(pool);
    });
    return () => {
      alive = false;
    };
  }, []);
  const [shuffleIdx, setShuffleIdx] = useState(0);
  useEffect(() => {
    if (heroPool.length < 2) return;
    const t = window.setInterval(() => {
      setShuffleIdx((i) => (i + 1) % heroPool.length);
    }, 10500);
    return () => window.clearInterval(t);
  }, [heroPool.length]);
  const hero: MediaItem | null = heroPool.length ? heroPool[shuffleIdx % heroPool.length] : null;
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail as { ok: boolean } | undefined;
      if (d) setHydrateError(!d.ok);
    };
    window.addEventListener("pf-hydrate", h);
    return () => window.removeEventListener("pf-hydrate", h);
  }, []);
  const retry = async () => {
    setRetrying(true);
    try {
      const retryHydrate = (profileDb as typeof profileDb & { retryHydrate?: () => Promise<void> })
        .retryHydrate;
      await retryHydrate?.();
    } finally {
      setRetrying(false);
    }
  };
  const tileRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const navCount = profiles.length + (!isGuest && profiles.length < MAX_PROFILES ? 1 : 0);
  const [selIdx, setSelIdx] = useState(0);
  const [navOn, setNavOn] = useState(false);
  const navActivateRef = useRef<(idx: number) => void>(() => {});
  navActivateRef.current = (idx) => {
    const p = profiles[idx];
    if (p) pickProfile(p);
    else if (idx === profiles.length) tryCreate();
  };
  useEffect(() => {
    if (editing || creating || pinFor || confirmDelete) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (navCount === 0) return;
      if (e.key === "Enter") {
        if (!navOn || (t && t !== document.body)) return;
        e.preventDefault();
        navActivateRef.current(Math.min(Math.max(selIdx, 0), navCount - 1));
        return;
      }
      e.preventDefault();
      const cur = Math.min(Math.max(selIdx, 0), navCount - 1);
      const next = e.key === "ArrowDown" ? (cur + 1) % navCount : (cur - 1 + navCount) % navCount;
      setSelIdx(next);
      setNavOn(true);
      tileRefs.current[next]?.focus({ preventScroll: true });
      tileRefs.current[next]?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selIdx, navCount, navOn, editing, creating, pinFor, confirmDelete]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [listFades, setListFades] = useState({ top: false, bottom: false });
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const update = () => {
      const overflow = el.scrollHeight - el.clientHeight;
      const top = overflow > 1 && el.scrollTop > 1;
      const bottom = overflow > 1 && el.scrollTop < overflow - 1;
      setListFades((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro.disconnect();
    };
  }, [profiles.length, creating, isGuest]);
  const enterProfile = (p: Profile) => {
    markProfilePickedInRuntime();
    setActiveId(p.id);
    mergeGuestDataIntoActiveProfile();
    setLeaving(true);
    // Return to whatever the gate interrupted (refreshed episode, shared title
    // link); fall back to the home page when there's nothing stored.
    const target = takePostProfilePath();
    window.setTimeout(() => navigate({ to: target }), 700);
  };
  const pickProfile = (p: Profile) => {
    if (profileHasPin(p)) {
      setPinPurpose("select");
      setPinFor(p);
      return;
    }
    enterProfile(p);
  };
  const editProfile = (p: Profile) => {
    setStartOnAvatarPicker(false);
    if (profileHasPin(p) && !managementUnlockedProfiles.has(p.id)) {
      setPinPurpose("edit");
      setPinFor(p);
      return;
    }
    setEditing(p);
  };
  useEffect(() => {
    if (!editActive) return;
    const activeProfile = profiles.find((profile) => profile.id === getActiveId());
    if (!activeProfile) return;
    setStartOnAvatarPicker(!!editAvatar);
    if (profileHasPin(activeProfile) && !managementUnlockedProfiles.has(activeProfile.id)) {
      setPinPurpose("edit");
      setPinFor(activeProfile);
    } else {
      setEditing(activeProfile);
    }
    void navigate({
      to: "/profiles",
      search: { editActive: false, returnToSettings },
      replace: true,
    });
  }, [editActive, editAvatar, managementUnlockedProfiles, navigate, profiles, returnToSettings]);
  const toggleManage = () => {
    if (manage) {
      setManage(false);
      setManagementUnlockedProfiles(new Set());
      return;
    }
    const protectedProfile =
      profiles[selIdx] && profileHasPin(profiles[selIdx])
        ? profiles[selIdx]
        : profiles.find(profileHasPin);
    if (protectedProfile) {
      setPinPurpose("manage-access");
      setPinFor(protectedProfile);
      return;
    }
    setManage(true);
  };
  const tryCreate = () => {
    if (isGuest) {
      toast.info("Sign in to create more profiles.", {
        action: { label: "Sign in", onClick: () => navigate({ to: "/auth" }) },
      });
      return;
    }
    if (profiles.length >= MAX_PROFILES) {
      toast.error(`You can have up to ${MAX_PROFILES} profiles per account.`);
      return;
    }
    setCreating(true);
  };
  return (
    <TvLayout
      leaving={leaving}
      hero={hero}
      manage={manage}
      isGuest={isGuest}
      hasProfiles={profiles.length > 0 || creating}
    >
      <div className="flex w-full min-h-0 flex-1 flex-col max-w-6xl pl-9 md:pl-0">
        <div className="absolute right-4 top-4 z-30 flex flex-row flex-nowrap items-center gap-2 py-1 max-w-[calc(100vw-2rem)] overflow-x-auto overscroll-x-contain no-scrollbar">
          {!isGuest && profiles.length > 0 && (
            <button
              type="button"
              onClick={toggleManage}
              aria-label={manage ? "Done managing profiles" : "Manage profiles"}
              aria-pressed={manage}
              title={manage ? "Done" : "Manage profiles"}
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-white md:hidden ${manage ? "bg-white text-black" : "text-white/60 hover:text-white hover:bg-white/10"}`}
            >
              {manage ? <X size={18} /> : <PencilLine size={18} />}
            </button>
          )}
          {isGuest ? (
            <Link
              to="/auth"
              aria-label="Sign in or sign up"
              title="Sign in / Sign up"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors focus-visible:ring-2 focus-visible:ring-white"
            >
              <LogIn size={20} />
            </Link>
          ) : (
            <button
              onClick={async () => {
                await logout();
                navigate({ to: "/auth" });
              }}
              aria-label="Sign out"
              title="Sign out"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors focus-visible:ring-2 focus-visible:ring-white"
            >
              <LogOut size={20} className="drop-shadow-[0_1px_4px_rgba(255,255,255,0.55)]" />
            </button>
          )}
        </div>
        {isGuest && (
          <p className="shrink-0 text-left text-sm leading-relaxed text-amber-300 mb-6 pr-4">
            You're in <span className="font-semibold">Guest mode</span> — data is device-local.{" "}
            <Link to="/auth" className="underline text-white">
              Sign in to sync & add profiles
            </Link>
          </p>
        )}
        {hydrateError && !isGuest && (
          <div className="max-w-lg mx-auto mb-6 flex shrink-0 items-center gap-3 bg-red-500/10 border border-red-500/30 text-red-200 rounded-lg px-4 py-3">
            <span className="flex-1 text-sm">Couldn't load your profiles from the cloud.</span>
            <button
              onClick={retry}
              disabled={retrying}
              className="text-xs bg-white/10 hover:bg-white/20 disabled:opacity-60 px-3 py-1.5 rounded inline-flex items-center gap-1 font-semibold"
            >
              <RefreshCw size={12} className={retrying ? "animate-spin" : ""} />{" "}
              {retrying ? "Retrying…" : "Retry"}
            </button>
          </div>
        )}
        {profiles.length === 0 && !creating ? (
          <div className="text-center">
            {isGuest ? (
              <p className="text-white/60">Setting up your guest profile…</p>
            ) : (
              <button
                onClick={tryCreate}
                className="bg-[var(--brand)] px-6 py-2.5 rounded font-semibold hover:bg-[var(--brand)]/85 inline-flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-white"
              >
                <Plus size={16} /> Create profile
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="relative min-h-0 flex-1">
              <div
                ref={listRef}
                className="no-scrollbar profile-select-scroll absolute inset-0 -ml-11 overflow-y-auto overflow-x-hidden pb-2 pl-11 pr-1 pt-[clamp(1.25rem,3dvh,2rem)]"
              >
                <div
                  aria-hidden
                  style={{ opacity: listFades.top ? 1 : 0 }}
                  className="pointer-events-none absolute left-0 right-0 top-0 z-10 h-3 bg-gradient-to-b from-black to-transparent transition-opacity duration-200 hidden md:block"
                />
                <div
                  aria-hidden
                  style={{ opacity: listFades.bottom ? 1 : 0 }}
                  className="pointer-events-none absolute left-0 right-0 bottom-0 z-10 h-3 bg-gradient-to-t from-black to-transparent transition-opacity duration-200 hidden md:block"
                />
                <div className="flex flex-col items-start gap-[clamp(0.875rem,2.6dvh,1.25rem)] md:gap-[clamp(1.25rem,3.4dvh,2rem)]">
                  {profiles.map((p, i) => (
                    <ProfileTile
                      key={p.id}
                      profile={p}
                      manage={manage && !isGuest}
                      selected={selIdx === i}
                      index={i}
                      tileRef={(el) => (tileRefs.current[i] = el)}
                      onFocusSelection={() => setSelIdx(i)}
                      onPick={() => pickProfile(p)}
                      onEdit={() => !isGuest && editProfile(p)}
                    />
                  ))}
                  {!isGuest && profiles.length < MAX_PROFILES && (
                    <button
                      ref={(el) => {
                        tileRefs.current[profiles.length] = el;
                      }}
                      onClick={tryCreate}
                      title="Add profile"
                      aria-label="Add profile"
                      className="group focus-visible:outline-none"
                    >
                      <div
                        className={`w-[clamp(4.25rem,12dvh,6rem)] h-[clamp(4.25rem,12dvh,6rem)] md:w-[clamp(5.25rem,16dvh,7.5rem)] md:h-[clamp(5.25rem,16dvh,7.5rem)] grid place-items-center rounded-lg border-2 border-dashed border-white/30 text-4xl text-white/40 group-hover:scale-105 group-hover:border-white group-hover:text-white group-focus-visible:ring-4 group-focus-visible:ring-white transition-transform transition-colors duration-200 ${navOn && selIdx === profiles.length ? "ring-4 ring-white" : ""}`}
                      >
                        <Plus size={30} />
                      </div>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
        {(creating || editing) && (
          <ProfileEditor
            initial={editing}
            startOnAvatarPicker={startOnAvatarPicker}
            onClose={() => {
              setCreating(false);
              setEditing(null);
              setStartOnAvatarPicker(false);
              if (returnToSettings) window.history.back();
            }}
            onRequestDelete={(p) => {
              setEditing(null);
              setStartOnAvatarPicker(false);
              setConfirmDelete(p);
            }}
          />
        )}
        {pinFor && (
          <PinPrompt
            profile={pinFor}
            purpose={pinPurpose}
            onClose={() => {
              setPinFor(null);
              if (returnToSettings) window.history.back();
            }}
            onUnlock={() => {
              const p = pinFor;
              const purpose = pinPurpose;
              setPinFor(null);
              if (!p) return;
              if (purpose === "select") {
                enterProfile(p);
                return;
              }
              if (purpose === "manage-access") {
                setManagementUnlockedProfiles((current) => new Set(current).add(p.id));
                setManage(true);
              } else {
                if (manage) {
                  setManagementUnlockedProfiles((current) => new Set(current).add(p.id));
                }
                setEditing(p);
              }
            }}
          />
        )}
        {confirmDelete && (
          <ConfirmDelete
            profile={confirmDelete}
            onCancel={() => setConfirmDelete(null)}
            onConfirm={() => {
              try {
                profileDb.remove(confirmDelete.id);
                toast.success(`Deleted profile "${confirmDelete.name}"`);
              } catch (e) {
                toast.error(friendlyError(e, "Couldn't delete profile."));
              }
              setConfirmDelete(null);
            }}
          />
        )}
      </div>
    </TvLayout>
  );
}
function TvLayout({
  leaving,
  hero,
  children,
  manage,
  isGuest,
  hasProfiles,
}: {
  leaving: boolean;
  hero: MediaItem | null;
  children: React.ReactNode;
  manage: boolean;
  isGuest: boolean;
  hasProfiles: boolean;
}) {
  const heroImagesQ = useQuery({
    queryKey: ["card-art", hero?.type, hero?.id],
    queryFn: () => api.cardArt(hero!.type as "movie" | "tv", hero!.id),
    enabled: !!hero && hero.type !== "anime",
    staleTime: 24 * 60 * 60 * 1000,
  });
  const animeLogoQ = useQuery<AnimeArtwork | null>({
    queryKey: ["profile-hero-anime-logo", hero?.title],
    queryFn: () => api.animeArtwork(hero!.title, hero?.year ?? hero?.releaseDate ?? null),
    enabled: !!hero && hero.type === "anime" && !!hero.title,
    staleTime: 24 * 60 * 60 * 1000,
  });
  const heroLogoUrl =
    pickTitleLogoUrl(heroImagesQ.data?.logos) || animeLogoQ.data?.logo || undefined;
  return (
    <div className="relative min-h-screen bg-black text-white overflow-hidden">
      <div
        data-profile-picker-background=""
        className="pointer-events-none fixed inset-0 overflow-hidden md:inset-y-0 md:left-auto md:right-0 md:w-[55%]"
      >
        {hero?.backdrop && (
          <img
            key={hero.backdrop}
            src={hero.backdrop}
            alt=""
            className="absolute inset-0 w-full h-full object-cover pf-hero-in pf-hero-zoom"
          />
        )}
        <div
          data-profile-picker-shade=""
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(to right, #000 0%, rgba(0,0,0,0.35) 45%, rgba(0,0,0,0.15) 100%)",
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-1/2"
          style={{ background: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, transparent 100%)" }}
        />
        <div data-profile-picker-shade="" className="absolute inset-0 bg-black/45 md:hidden" />
        {hero && (
          <div className="absolute bottom-10 right-10 hidden h-56 max-w-[520px] overflow-hidden text-right md:flex md:flex-col md:justify-end">
            <div key={hero.title} className="flex w-full flex-col pf-hero-in">
              <div className="flex h-24 w-full shrink-0 items-end justify-end overflow-hidden">
                {heroLogoUrl ? (
                  <img
                    src={heroLogoUrl}
                    alt={hero.title}
                    className="ml-auto max-h-24 w-auto max-w-[min(420px,calc(55vw_-_88px))] object-contain drop-shadow-2xl"
                    draggable={false}
                  />
                ) : (
                  <div className="line-clamp-2 ml-auto max-w-[min(420px,calc(55vw_-_88px))] text-4xl xl:text-5xl font-display font-black tracking-tight drop-shadow-lg">
                    {hero.title}
                  </div>
                )}
              </div>
              <HeroTagline item={hero} />
            </div>
          </div>
        )}
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 hidden bg-black md:block"
        style={{ left: "calc(45% - 6px)", width: "8px" }}
      />
      <div className="profile-picker-viewport relative z-10 h-dvh overflow-hidden grid place-items-center px-4 py-6 md:py-10">
        <div
          className={`flex h-full w-full flex-col ${manage || !hasProfiles ? "max-w-6xl" : "max-w-6xl md:max-w-[560px] md:justify-self-start md:pl-[7vw]"}`}
        >
          <div className="mb-2 shrink-0 pl-9 md:pl-1">
            <WatchWaveLogo
              alt="WATCHWAVE"
              className="watchwave-wordmark-image profile-picker-wordmark pointer-events-none"
            />
            <div className="profile-picker-heading mt-2 text-sm text-white/50 font-semibold tracking-wide">
              Choose a Profile
            </div>
          </div>
          {children}
          {hero && (
            <div className="mt-6 flex h-48 shrink-0 flex-col items-start justify-start overflow-hidden pl-9 md:hidden">
              <div key={`m-${hero.title}`} className="flex w-full flex-col pf-hero-in">
                <div className="flex h-20 w-full shrink-0 items-end overflow-hidden">
                  {heroLogoUrl ? (
                    <img
                      src={heroLogoUrl}
                      alt={hero.title}
                      className="max-h-20 w-auto max-w-[62vw] object-contain drop-shadow-2xl"
                      draggable={false}
                    />
                  ) : (
                    <div className="line-clamp-2 text-3xl font-display font-black tracking-tight drop-shadow-lg">
                      {hero.title}
                    </div>
                  )}
                </div>
                <HeroTagline item={hero} />
              </div>
            </div>
          )}
        </div>
      </div>
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-0 z-50 bg-black ${leaving ? "pf-profile-leave" : "opacity-0"}`}
        style={{ visibility: leaving ? "visible" : "hidden" }}
      />
    </div>
  );
}
function HeroTagline({ item }: { item: MediaItem }) {
  const today = new Date().toISOString().slice(0, 10);
  const fmt = (iso: string) => {
    const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  };
  let tagline = "Now Streaming";
  if (item.releaseDate && item.releaseDate > today) {
    tagline = `Premieres ${fmt(item.releaseDate)}`;
  } else if (item.nextEpisodeDate && item.nextEpisodeDate > today) {
    tagline = `New Episode ${fmt(item.nextEpisodeDate)}`;
  } else if (item.nextEpisodeDate) {
    tagline = "New Episode Coming Soon";
  } else if (item.releaseDate) {
    tagline = "Coming Soon";
  }
  const meta = [item.year, ...(item.genres || []).slice(0, 3)].filter(Boolean).join(" • ");
  return (
    <div className="mt-3">
      <div className="text-base text-white/80 font-semibold tracking-normal">{tagline}</div>
      {meta && <div className="mt-1 text-sm text-white/80 font-medium tracking-normal">{meta}</div>}
    </div>
  );
}
function ProfileTile({
  profile,
  manage,
  selected,
  index,
  tileRef,
  onFocusSelection,
  onPick,
  onEdit,
}: {
  profile: Profile;
  manage: boolean;
  selected?: boolean;
  index: number;
  tileRef?: (el: HTMLButtonElement | null) => void;
  onFocusSelection: () => void;
  onPick: () => void;
  onEdit: () => void;
}) {
  const pencilVisible = selected;
  return (
    <div
      style={{ animationDelay: `${Math.min(index * 85, 510)}ms` }}
      data-profile-tile
      className="pf-profile-tile-in relative text-left"
      onMouseEnter={onFocusSelection}
    >
      <button
        ref={tileRef}
        onClick={() => {
          onFocusSelection();
          if (manage) {
            onEdit();
          } else {
            onPick();
          }
        }}
        onFocus={onFocusSelection}
        aria-label={manage ? `Edit ${profile.name}` : `Select ${profile.name}`}
        className={`group relative overflow-hidden w-[clamp(4.25rem,12dvh,6rem)] h-[clamp(4.25rem,12dvh,6rem)] md:w-[clamp(5.25rem,16dvh,7.5rem)] md:h-[clamp(5.25rem,16dvh,7.5rem)] grid place-items-center rounded-lg bg-transparent ring-4 transition-[box-shadow,transform] duration-200 hover:scale-[1.08] focus-visible:outline-none focus-visible:scale-[1.08] focus-visible:ring-white ${selected ? "ring-white shadow-[0_0_0_2px_rgba(255,255,255,0.9),0_0_20px_rgba(255,255,255,0.18)]" : "ring-transparent shadow-none"}`}
      >
        {renderAvatar(profile.avatar, 40, selected)}
        {profileHasPin(profile) && !manage && <span className="sr-only">Locked profile</span>}
        {manage && (
          <span className="absolute bottom-1 right-1 z-10 grid h-7 w-7 place-items-center rounded-full border border-white/30 bg-black/75 text-white shadow-lg pointer-events-none">
            <PencilLine size={15} />
          </span>
        )}
        {profile.kids && (
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 bg-[var(--brand)] text-white text-sm font-bold px-2.5 py-1 rounded shadow-md z-20">
            Kids
          </span>
        )}
      </button>
      <span aria-hidden className="hidden md:block absolute -left-11 top-0 h-full w-11" />
      {!manage && pencilVisible && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          aria-label={`Manage ${profile.name}`}
          title="Manage profile"
          className="absolute -left-[2.375rem] top-1/2 -translate-y-1/2 z-20 grid h-7 w-7 place-items-center text-white/90 transition-transform hover:scale-110 md:-left-11 md:h-8 md:w-8"
        >
          <PencilLine size={20} className="h-5 w-5 md:h-[23px] md:w-[23px]" strokeWidth={2.5} />
        </button>
      )}
      <div className="absolute left-[calc(100%+1rem)] md:left-[calc(100%+1.25rem)] top-1/2 -translate-y-1/2 max-w-[52vw] md:max-w-[22rem] text-left">
        <p className="truncate text-[clamp(1rem,2.4dvh,1.25rem)] md:text-[clamp(1.4rem,3.2dvh,1.875rem)] font-bold text-white whitespace-nowrap pointer-events-none">
          {profile.name}
        </p>
        {profileHasPin(profile) && !manage && (
          <div className="mt-1 flex justify-start">
            <span className="inline-flex h-6 w-6 items-center justify-center text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]">
              <Lock size={18} strokeWidth={2.8} />
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
function PinPrompt({
  profile,
  purpose,
  onClose,
  onUnlock,
}: {
  profile: Profile;
  purpose: "select" | "manage-access" | "edit";
  onClose: () => void;
  onUnlock: () => void;
}) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (pin.length < 4) {
      setErr("Enter your 4-digit PIN.");
      return;
    }
    setBusy(true);
    try {
      const ok = await verifyPin(pin, profile);
      if (!ok) {
        setErr("Incorrect PIN. Please try again.");
        setPin("");
        return;
      }
      onUnlock();
    } catch (e) {
      setErr(friendlyError(e, "Couldn't verify PIN."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-lock-heading"
      className="fixed inset-0 z-[90] bg-black/95 grid place-items-center p-4"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-gradient-to-b from-zinc-900 to-black p-7 text-center shadow-2xl"
      >
        <div className="flex justify-end -mt-2 -mr-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>
        <div className="relative w-24 h-24 mx-auto rounded-2xl mb-4 overflow-hidden">
          {renderAvatar(profile.avatar, 56)}
        </div>
        <h2 id="profile-lock-heading" className="text-xl font-bold tracking-tight">
          Profile Lock
        </h2>
        <p className="text-sm text-white/60 mt-1 mb-6">
          {purpose === "select" ? "Enter the PIN for " : "Enter the PIN to manage "}
          <span className="text-white font-semibold">{profile.name}</span>.
        </p>
        <input
          autoFocus
          value={pin}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, "").slice(0, 4));
            setErr(null);
          }}
          inputMode="numeric"
          placeholder="••••"
          aria-label="Enter profile PIN"
          className="w-44 mx-auto block bg-white/5 border border-white/20 focus:border-[var(--brand)] focus:outline-none rounded-xl px-3 py-3 text-center text-3xl tracking-[0.6em] font-mono"
        />
        {err && <p className="mt-3 text-sm text-red-400">{err}</p>}
        <button
          type="submit"
          disabled={busy || pin.length < 4}
          className="mt-6 w-full bg-white text-black font-bold py-3 rounded-xl hover:bg-white/90 disabled:opacity-50 transition"
        >
          {busy ? "Checking…" : purpose === "select" ? "Unlock" : "Continue"}
        </button>
      </form>
    </div>
  );
}
function ConfirmDelete({
  profile,
  onCancel,
  onConfirm,
}: {
  profile: Profile;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-delete-heading"
      className="fixed inset-0 z-[90] bg-black/90 grid place-items-center p-4"
    >
      <div className="bg-zinc-950 border border-white/10 rounded-xl max-w-sm w-full p-6">
        <h2 id="profile-delete-heading" className="text-xl font-bold">
          Delete profile?
        </h2>
        <p className="mt-2 text-sm text-white/70">
          "{profile.name}" and its list, history and continue-watching will be erased.
        </p>
        <div className="mt-5 flex gap-2 justify-end">
          <button onClick={onCancel} className="px-4 py-2 rounded bg-white/10 hover:bg-white/20">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-4 py-2 rounded bg-red-600 hover:bg-red-500 font-semibold"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
type ProfileAvatarOption = { name: string; url: string };

function ProfileAvatarStrip({
  label,
  options,
  avatar,
  onSelect,
}: {
  label: string;
  options: ProfileAvatarOption[];
  avatar: string;
  onSelect: (url: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const scrollTarget = useRef(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;

    const updateScrollState = () => {
      setAtStart(row.scrollLeft <= 4);
      setAtEnd(row.scrollLeft + row.clientWidth >= row.scrollWidth - 4);
    };
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(row);
    Array.from(row.children).forEach((child) => observer.observe(child));
    const mutationObserver = new MutationObserver(() => {
      Array.from(row.children).forEach((child) => observer.observe(child));
      updateScrollState();
    });
    mutationObserver.observe(row, { childList: true });
    const resetScrollTarget = () => {
      scrollTarget.current = row.scrollLeft;
    };
    const settleScrollTarget = () => {
      scrollTarget.current = row.scrollLeft;
    };
    row.addEventListener("scroll", updateScrollState, { passive: true });
    row.addEventListener("scrollend", settleScrollTarget);
    row.addEventListener("wheel", resetScrollTarget, { passive: true });
    row.addEventListener("touchstart", resetScrollTarget, { passive: true });
    row.addEventListener("pointerdown", resetScrollTarget, { passive: true });
    updateScrollState();

    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
      row.removeEventListener("scroll", updateScrollState);
      row.removeEventListener("scrollend", settleScrollTarget);
      row.removeEventListener("wheel", resetScrollTarget);
      row.removeEventListener("touchstart", resetScrollTarget);
      row.removeEventListener("pointerdown", resetScrollTarget);
    };
  }, [options.length]);

  const scroll = (direction: -1 | 1) => {
    const row = ref.current;
    if (!row) return;

    const firstAvatar = row.firstElementChild;
    const avatarWidth = firstAvatar?.getBoundingClientRect().width ?? 144;
    const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 12;
    const step = (avatarWidth + gap) * 2;
    const maxScroll = row.scrollWidth - row.clientWidth;
    const currentTarget = Math.max(row.scrollLeft, scrollTarget.current);
    const nextTarget = Math.max(0, Math.min(maxScroll, currentTarget + step * direction));

    scrollTarget.current = nextTarget;
    row.scrollTo({ left: nextTarget, behavior: "smooth" });
  };

  return (
    <div className="profile-avatar-picker-strip">
      <button
        type="button"
        className="profile-avatar-picker-arrow is-left"
        onClick={() => scroll(-1)}
        aria-label={`Scroll ${label} left`}
        title={`Scroll ${label} left`}
        disabled={atStart}
      >
        <ChevronLeft size={36} strokeWidth={2.75} />
      </button>
      <div ref={ref} className="profile-avatar-picker-row" role="group" aria-label={label}>
        {options.map((option) => {
          const selected = avatar === `img:${option.url}`;
          return (
            <button
              type="button"
              key={option.name}
              onClick={() => onSelect(option.url)}
              aria-label={`Choose ${option.name} avatar`}
              aria-pressed={selected}
              className={`profile-avatar-choice ${selected ? "is-selected" : ""}`}
            >
              <img src={option.url} alt="" loading="lazy" decoding="async" />
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="profile-avatar-picker-arrow is-right"
        onClick={() => scroll(1)}
        aria-label={`Scroll ${label} right`}
        title={`Scroll ${label} right`}
        disabled={atEnd}
      >
        <ChevronRight size={36} strokeWidth={2.75} />
      </button>
    </div>
  );
}

function ProfileEditor({
  initial,
  startOnAvatarPicker = false,
  onClose,
  onRequestDelete,
}: {
  initial: Profile | null;
  startOnAvatarPicker?: boolean;
  onClose: () => void;
  onRequestDelete: (p: Profile) => void;
}) {
  const [choosingAvatar, setChoosingAvatar] = useState(startOnAvatarPicker);
  const [name, setName] = useState(initial?.name || "");
  const [avatar, setAvatar] = useState(
    initial?.avatar || `img:${stockUrl("thumbs", STOCK_SEEDS[0])}`,
  );
  const [pin, setPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [pinEnabled, setPinEnabled] = useState(false);
  const [clearPin, setClearPin] = useState(false);
  const [kids, setKids] = useState(initial?.kids || false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chooseAvatar = (url: string) => {
    setAvatar(`img:${url}`);
    setChoosingAvatar(false);
  };
  const save = async () => {
    setErr(null);
    const n = name.trim();
    if (!n) {
      setErr("Please enter a name.");
      return;
    }
    if (
      initial &&
      profileHasPin(initial) &&
      (pinEnabled || clearPin) &&
      !/^\d{4,12}$/.test(currentPin)
    ) {
      setErr("Enter the current 4–12 digit PIN first.");
      return;
    }
    if (pin && !/^\d{4}$/.test(pin)) {
      setErr("PIN must be exactly 4 digits.");
      return;
    }
    setBusy(true);
    try {
      let targetId: string;
      if (initial) {
        if (clearPin) await setProfilePin(initial.id, null, currentPin);
        else if (pin) await setProfilePin(initial.id, pin, currentPin || undefined);
        const updated = profileDb.update(initial.id, { name: n, avatar, kids });
        targetId = updated?.id ?? initial.id;
      } else {
        const p = profileDb.insert({ name: n, avatar, kids });
        targetId = p.id;
        if (!getActiveId()) setActiveId(p.id);
        if (pin) await setProfilePin(targetId, pin);
      }
      onClose();
    } catch (e) {
      const msg = friendlyError(e, "Couldn't save profile.");
      setErr(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="profile-editor-page">
      <button
        className="profile-editor-close"
        onClick={() => (choosingAvatar ? setChoosingAvatar(false) : onClose())}
        aria-label={choosingAvatar ? "Back to profile editor" : "Close profile editor"}
      >
        {choosingAvatar ? <ArrowLeft size={20} /> : <X size={20} />}
      </button>
      {choosingAvatar ? (
        <main className="profile-avatar-picker-main">
          <h1>Choose an avatar</h1>
          {NETFLIX_PROFILE_AVATAR_GROUPS.map((group) => (
            <section className="profile-avatar-picker-group" key={group.title}>
              <h2>{group.title}</h2>
              <ProfileAvatarStrip
                label={group.title}
                options={group.images}
                avatar={avatar}
                onSelect={chooseAvatar}
              />
            </section>
          ))}
          <section className="profile-avatar-picker-group" aria-label="Classic avatars">
            <h2>Classic</h2>
            <ProfileAvatarStrip
              label="Classic avatars"
              options={AVATAR_OPTIONS}
              avatar={avatar}
              onSelect={chooseAvatar}
            />
          </section>
        </main>
      ) : (
        <main className="profile-editor-main">
          <section className="signup-centered profile-editor-content">
            <h1>{initial ? "Edit your profile" : "Choose your profile"}</h1>
            <div className="profile-current-avatar">
              <div className="profile-current-avatar-image">{renderAvatar(avatar, 64)}</div>
              <button
                type="button"
                onClick={() => setChoosingAvatar(true)}
                aria-label="Choose profile avatar"
                title="Choose avatar"
                className="profile-current-avatar-edit"
              >
                <PencilLine size={18} />
              </button>
            </div>
            <div className="signup-profile-form profile-editor-form">
              <input
                className="signup-input"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setErr(null);
                }}
                maxLength={24}
                placeholder="Name your profile"
              />
              {initial && profileHasPin(initial) ? (
                <div className="profile-pin-actions">
                  {!pinEnabled ? (
                    <button
                      type="button"
                      className="profile-pin-action"
                      onClick={() => {
                        setPinEnabled(true);
                        setClearPin(false);
                        setCurrentPin("");
                      }}
                    >
                      Change PIN
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="profile-pin-action"
                      onClick={() => {
                        setPinEnabled(false);
                        setPin("");
                        setCurrentPin("");
                      }}
                    >
                      Cancel PIN change
                    </button>
                  )}
                  <button
                    type="button"
                    className="profile-pin-action profile-pin-remove"
                    onClick={() => {
                      setClearPin((current) => !current);
                      setPinEnabled(false);
                      setPin("");
                      setCurrentPin("");
                    }}
                  >
                    {clearPin ? "Keep existing PIN" : "Remove PIN"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="profile-pin-action profile-pin-add"
                  onClick={() => {
                    setPinEnabled((current) => !current);
                    setPin("");
                  }}
                >
                  {pinEnabled ? "Cancel PIN" : "Add a PIN"}
                </button>
              )}
              {initial && profileHasPin(initial) && (pinEnabled || clearPin) && (
                <input
                  className="signup-input signup-input-spaced"
                  value={currentPin}
                  onChange={(event) => {
                    setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 12));
                    setErr(null);
                  }}
                  placeholder="Current PIN"
                  inputMode="numeric"
                  autoComplete="current-password"
                />
              )}
              {pinEnabled && (
                <input
                  className="signup-input signup-input-spaced"
                  value={pin}
                  onChange={(event) => {
                    setPin(event.target.value.replace(/\D/g, "").slice(0, 4));
                    setErr(null);
                  }}
                  placeholder="4-digit PIN"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  disabled={clearPin}
                />
              )}
              <label className="signup-check-row">
                <input
                  type="checkbox"
                  checked={kids}
                  onChange={(event) => setKids(event.target.checked)}
                />
                Kids profile
              </label>
              {err && <p className="signup-error">{err}</p>}
            </div>
            <div className="profile-editor-actions">
              <button
                type="button"
                className="signup-continue"
                disabled={busy}
                onClick={() => void save()}
              >
                <Check size={18} /> {busy ? "Saving…" : "Save profile"}
              </button>
              {initial && (
                <button
                  type="button"
                  className="profile-editor-delete"
                  onClick={() => onRequestDelete(initial)}
                  aria-label="Delete profile"
                >
                  <Trash2 size={18} /> Delete profile
                </button>
              )}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
const STOCK_SEEDS = ["Ruby", "Sky", "Gold", "Violet", "Mint", "Rose", "Slate"];
function stockUrl(style: string, seed: string) {
  if (style === "thumbs") return thumbsAvatarUrl(seed);
  return `https://api.dicebear.com/7.x/${style}/svg?seed=${encodeURIComponent(seed)}&backgroundType=gradientLinear`;
}
const AVATAR_OPTIONS = [
  ...STOCK_SEEDS.map((name) => ({ name, url: stockUrl("thumbs", name) })),
  ...EXTRA_PROFILE_AVATARS,
];
