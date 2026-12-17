import { mergeGuestDataIntoActiveProfile } from "@/lib/storage";
// Onboarding flow for brand-new signups. 3 steps:
//   1. Welcome + display name
//   2. Pick a few titles you like → seeds My List
//   3. Create your first profile (name + avatar) → becomes active profile
// After completion, sets users/{uid}.onboardedAt so the gate stops
// routing back here on subsequent visits.
//
// Visual language mirrors the Netflix signup flow: light gray page, slim
// header with the red logo, a centered "STEP X OF 4" label, and one clean
// white card per step ending in a full-width red button.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, Check, SkipForward, Monitor, Smartphone, Tablet, Tv, Zap } from "lucide-react";
import { useAuth } from "@/lib/authContext";
import { useQuery } from "@/lib/dataFetch";
import { api, img, type MediaItem } from "@/lib/api";
import { profileDb, setActiveId, type Profile } from "@/lib/profileDb";
import { takePostProfilePath } from "@/lib/postProfileRedirect";
import { storage } from "@/lib/storage";
import { setLikeAndList } from "@/lib/titleState";
import { cacheItemGenres } from "@/lib/recommendationEngine";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeUsername } from "@/lib/sanitize";
import { notify } from "@/lib/notify";
import { friendlyError, isPermissionDenied } from "@/lib/errors";
import { RowSkeleton } from "@/components/Skeletons";
import { ErrorState } from "@/components/states/ErrorState";
import { useDisplayMode, type Mode } from "@/lib/displayMode";
import { EXTRA_PROFILE_AVATARS, thumbsAvatarUrl } from "@/lib/profileAvatarOptions";
import { SHOW_PROFILE_AVATAR_GROUPS } from "@/lib/netflixProfileAvatars";

export const Route = createFileRoute("/onboarding")({
  component: OnboardingPage,
  head: () => ({
    meta: [
      { title: "Welcome — WatchWave" },
      { name: "description", content: "Set up your WatchWave profile." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Welcome — WatchWave" },
      { property: "og:description", content: "Set up your WatchWave profile." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

import {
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

// Legacy icon-key avatars — kept only so profiles created before
// thumbs-only still render; the pickers no longer offer them.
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

function renderAvatar(key: string | undefined, size = 44) {
  if (key && key.startsWith("img:")) {
    const url = key.slice(4);
    return <img src={url} alt="" className="absolute inset-0 w-full h-full object-cover" />;
  }
  const Icon = AVATAR_ICONS[key || "popcorn"] || Popcorn;
  return <Icon size={size} strokeWidth={1.75} className="text-white" />;
}

// Stock avatar picker (DiceBear) — "thumbs" style only, identical source to
// profiles.tsx so selecting the same seed produces the same image everywhere.
const STOCK_SEEDS = [
  "Zara",
  "Orion",
  "Nova",
  "Kai",
  "Luna",
  "Rex",
  "Milo",
  "Ivy",
  "Juno",
  "Atlas",
  "Ember",
  "Sage",
  "Rune",
  "Vega",
  "Onyx",
  "Wren",
  "Pixel",
  "Neo",
  "Aria",
  "Blitz",
  "Comet",
  "Dune",
  "Echo",
  "Flux",
];

function stockUrl(style: string, seed: string) {
  if (style === "thumbs") return thumbsAvatarUrl(seed);
  return `https://api.dicebear.com/7.x/${style}/svg?seed=${encodeURIComponent(seed)}&backgroundType=gradientLinear`;
}

const STOCK_AVATARS = [
  ...STOCK_SEEDS.map((seed) => ({ name: seed, url: stockUrl("thumbs", seed) })),
  ...EXTRA_PROFILE_AVATARS,
  ...SHOW_PROFILE_AVATAR_GROUPS.flatMap((group) => group.images),
];

async function wait(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryPermissionThrottle<T>(write: () => Promise<T>): Promise<T | null> {
  try {
    return await write();
  } catch (e) {
    if (!isPermissionDenied(e)) throw e;
    await wait(650);
    try {
      return await write();
    } catch (retryError) {
      if (isPermissionDenied(retryError)) {
        console.warn("[onboarding] Non-blocking cloud write skipped", retryError);
        return null;
      }
      throw retryError;
    }
  }
}

function PosterAvatarPicker({ current, onPick }: { current: string; onPick: (v: string) => void }) {
  return (
    <div className="mb-6">
      <p className="text-xs tracking-widest text-white/45 mb-2 text-left">Avatars</p>
      <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 max-h-44 sm:max-h-52 overflow-y-auto pr-1">
        {STOCK_AVATARS.map(({ name, url }) => {
          const key = `img:${url}`;
          const selected = current === key;
          return (
            <button
              key={name}
              type="button"
              onClick={() => onPick(key)}
              title={name}
              className={`aspect-square rounded-lg overflow-hidden border transition bg-white/[0.05] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--brand)]/40 ${
                selected
                  ? "border-[var(--brand)] ring-2 ring-[var(--brand)]/60"
                  : "border-white/15 hover:border-white/30"
              }`}
            >
              <img src={url} alt={name} className="w-full h-full object-cover" loading="lazy" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Netflix-style card shell: centered column, small step label, heading +
// optional subtext, then the white form card.
function StepShell({
  n,
  heading,
  sub,
  wide,
  children,
}: {
  n: number;
  heading: string;
  sub?: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`mx-auto w-full ${wide ? "max-w-3xl" : "max-w-lg"}`}>
      <h1
        className="text-center font-display font-bold leading-tight text-white"
        style={{ fontSize: "clamp(1.7rem, 3.4vw, 2.1rem)" }}
      >
        {heading}
      </h1>
      {sub && <p className="mt-2.5 text-center text-[15px] text-white/55 leading-relaxed">{sub}</p>}
      <div className="mt-7">{children}</div>
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="w-full inline-flex items-center justify-center gap-2 h-12 rounded-lg bg-[var(--brand)] hover:bg-[#f6121d] disabled:opacity-50 text-white font-medium text-[17px] transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--brand)]/40"
    >
      {children}
    </button>
  );
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="mt-5 w-full text-center text-[15px] text-white/60 hover:text-white hover:underline focus-visible:outline-none focus-visible:underline"
    >
      ← Back
    </button>
  );
}

function OnboardingPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { setMode } = useDisplayMode();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState("");
  const [pickedMode, setPickedMode] = useState<Mode>("auto");
  const [picked, setPicked] = useState<Record<string, MediaItem>>({});
  const [profileName, setProfileName] = useState("");
  const [avatar, setAvatar] = useState<string>(`img:${STOCK_AVATARS[0].url}`);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth" });
  }, [loading, user, navigate]);

  // Seed the name fields from the signed-in username exactly once, so the
  // user can freely clear the input without it snapping back to their handle.
  const [seededFromUser, setSeededFromUser] = useState(false);
  useEffect(() => {
    if (seededFromUser || !user?.username) return;
    setName(user.username);
    setProfileName(user.username);
    setSeededFromUser(true);
  }, [user, seededFromUser]);

  const trending = useQuery({
    queryKey: ["onb-trending"],
    queryFn: () => api.trending("week"),
    enabled: step === 3,
  });

  const togglePick = (item: MediaItem) => {
    const k = `${item.type}-${item.id}`;
    setPicked((p) => {
      const next = { ...p };
      if (next[k]) delete next[k];
      else next[k] = item;
      return next;
    });
  };

  const finish = async () => {
    if (!user) return;
    const pName = sanitizeUsername(profileName) || sanitizeUsername(name) || "Me";
    setSaving(true);
    try {
      // 1. Save display mode
      setMode(pickedMode);

      // 2. Create-or-reuse first profile (idempotent upsert into the cloud).
      const uid = user.uid;
      const existing = profileDb.all()[0];
      const now = Date.now();
      const profile: Profile = existing
        ? { ...existing, name: pName, avatar, updatedAt: now }
        : {
            id: Math.random().toString(36).slice(2, 10),
            name: pName,
            avatar,
            createdAt: now,
            updatedAt: now,
          };
      await retryPermissionThrottle(() => profileDb.pushCloud(profile));
      // Mirror to local cache so the rest of the flow (setWatchStatus,
      // getActiveId) sees the profile without waiting for cloud hydration.
      profileDb.upsertLocal(profile);
      setActiveId(profile.id);
      mergeGuestDataIntoActiveProfile();

      // 3. Seed My List + register the picks as taste signals.
      // Each picked favorite counts +15 toward the user's match (fire-like),
      // and is added to My List — all in ONE cloud write per title so the
      // per-doc rate limit isn't tripped (no "too fast" errors).
      const items = Object.values(picked);
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        try {
          cacheItemGenres(item);
          setLikeAndList(item, "fire", true);
          if (!storage.checkList(item.id, item.type)) storage.toggleList(item);
        } catch {
          /* per-item best-effort */
        }
        if (i < items.length - 1) await wait(120);
      }

      // 4. Mark the account as onboarded.
      await supabase
        .from("accounts")
        .update({ updated_at: new Date().toISOString() })
        .eq("user_id", uid);

      // Onboarding may have interrupted a shared link / deep page — finish
      // there instead of always landing on the home page.
      navigate({ to: takePostProfilePath() });
    } catch (e) {
      notify.error(friendlyError(e, "Couldn't finish setup. Please try again."), e);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen grid place-items-center bg-[#141414] text-white/70">
        <p>Setting things up…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#141414] text-white">
      {/* Slim header: logo + step counter + progress bar */}
      <header className="relative z-10 border-b border-white/10 bg-black/30 backdrop-blur-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between px-4 sm:px-6 h-16">
          <span className="flex h-full shrink-0 items-center">
            <img
              src="/assets/icon-128.png"
              alt="WatchWave"
              width={40}
              height={40}
              className="h-9 w-9 sm:h-10 sm:w-10 object-contain drop-shadow-[0_2px_6px_rgba(229,9,20,0.5)]"
              draggable={false}
            />
          </span>
          <span className="text-sm font-medium text-white/70 tabular-nums">Step {step} of 4</span>
        </div>
        {/* Segmented progress */}
        <div className="max-w-2xl mx-auto px-4 sm:px-6 pb-3 flex gap-1.5">
          {[1, 2, 3, 4].map((i) => (
            <span
              key={i}
              className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= step ? "bg-[var(--brand)]" : "bg-white/15"}`}
            />
          ))}
        </div>
      </header>

      <main className="relative z-10 flex-1 grid place-items-center px-4 py-10 sm:py-16">
        {step === 1 && (
          <StepWelcome key="s1" name={name} onName={setName} onNext={() => setStep(2)} />
        )}
        {step === 2 && (
          <StepMode
            key="s2"
            picked={pickedMode}
            onPick={setPickedMode}
            onNext={() => setStep(3)}
            onBack={() => setStep(1)}
          />
        )}
        {step === 3 && (
          <StepPicks
            key="s3"
            picked={picked}
            togglePick={togglePick}
            data={trending.data}
            loading={trending.isLoading}
            error={trending.isError}
            retry={() => trending.refetch()}
            onNext={() => setStep(4)}
            onSkip={() => {
              setPicked({});
              setStep(4);
            }}
          />
        )}
        {step === 4 && (
          <StepProfile
            key="s4"
            profileName={profileName}
            onProfileName={setProfileName}
            avatar={avatar}
            onAvatar={setAvatar}
            saving={saving}
            onFinish={finish}
          />
        )}
      </main>

      <footer className="relative z-10 border-t border-white/10 bg-black/30">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 text-center text-[12px] text-white/40">
          <p>WatchWave is a demo streaming experience. All titles © their respective owners.</p>
        </div>
      </footer>
    </div>
  );
}

function StepWelcome({
  name,
  onName,
  onNext,
}: {
  name: string;
  onName: (v: string) => void;
  onNext: () => void;
}) {
  const [touched, setTouched] = useState(false);
  const empty = !name.trim();
  const showError = touched && empty;
  const tryNext = () => {
    if (empty) {
      setTouched(true);
      return;
    }
    onNext();
  };
  return (
    <StepShell n={1} heading="Welcome to WatchWave">
      <p className="mb-6 text-[15px] leading-relaxed text-white/60">
        Let&apos;s set up your account so you can enjoy movies, TV shows, anime, live TV, and live
        sports in three quick steps.
      </p>
      <label htmlFor="onb-name" className="block text-[13px] font-medium text-white/80 mb-1.5">
        What should we call you?
      </label>
      <input
        id="onb-name"
        value={name}
        onChange={(e) => {
          onName(e.target.value);
          if (touched) setTouched(false);
        }}
        onBlur={() => setTouched(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            tryNext();
          }
        }}
        maxLength={40}
        autoFocus
        placeholder="Your name"
        aria-invalid={showError}
        aria-describedby={showError ? "onb-name-error" : undefined}
        className={`w-full h-12 px-3.5 rounded-lg bg-white/[0.06] border text-white text-[15px] placeholder:text-white/40 outline-none transition focus:ring-[3px] ${
          showError
            ? "border-[#b92d2b] focus:border-[#b92d2b] focus:ring-[#b92d2b]/15"
            : "border-white/15 focus:border-[var(--brand)] focus:ring-[var(--brand)]/15"
        }`}
      />
      {showError && (
        <p id="onb-name-error" className="mt-2 text-sm text-[#b92d2b]">
          Please enter a name to continue.
        </p>
      )}
      <div className="mt-7">
        <PrimaryButton onClick={tryNext}>
          Continue <ArrowRight size={18} />
        </PrimaryButton>
      </div>
    </StepShell>
  );
}

function StepMode({
  picked,
  onPick,
  onNext,
  onBack,
}: {
  picked: Mode;
  onPick: (m: Mode) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const options: { id: Mode; label: string; desc: string; Icon: typeof Monitor }[] = [
    { id: "auto", label: "Auto", desc: "Adapts to your screen automatically.", Icon: Zap },
    { id: "tv", label: "TV", desc: "Huge text, D-pad / arrow-key ready.", Icon: Tv },
    { id: "desktop", label: "Desktop", desc: "Full layout for mouse & keyboard.", Icon: Monitor },
    { id: "tablet", label: "Tablet", desc: "Roomy touch targets, landscape.", Icon: Tablet },
    { id: "mobile", label: "Mobile", desc: "Compact layout for phones.", Icon: Smartphone },
  ];
  return (
    <StepShell
      n={2}
      heading="How do you want it to look?"
      sub="Pick a display mode — you can change this later in Settings."
    >
      <div className="space-y-2.5">
        {options.map(({ id, label, desc, Icon }) => (
          <button
            key={id}
            onClick={() => onPick(id)}
            aria-pressed={picked === id}
            className={`w-full text-left flex items-center gap-3.5 px-4 py-3.5 rounded-lg border bg-white/[0.03] transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--brand)]/30 ${
              picked === id
                ? "border-[var(--brand)] ring-1 ring-[var(--brand)] bg-white/[0.04]"
                : "border-white/15 hover:border-white/30 hover:bg-white/[0.04]"
            }`}
          >
            <span
              className={`grid place-items-center w-5 h-5 rounded-full border-2 shrink-0 transition ${
                picked === id
                  ? "border-[var(--brand)] bg-[var(--brand)]"
                  : "border-white/40 bg-transparent"
              }`}
            >
              {picked === id && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
            </span>
            <Icon size={22} className={picked === id ? "text-[var(--brand)]" : "text-white/50"} />
            <span className="min-w-0">
              <span className="block text-[15px] font-medium text-white">{label}</span>
              <span className="block text-[13px] text-white/55">{desc}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="mt-7">
        <PrimaryButton onClick={onNext}>
          Continue <ArrowRight size={18} />
        </PrimaryButton>
      </div>
      <BackLink onClick={onBack} />
    </StepShell>
  );
}

function StepPicks({
  picked,
  togglePick,
  data,
  loading,
  error,
  retry,
  onNext,
  onSkip,
}: {
  picked: Record<string, MediaItem>;
  togglePick: (i: MediaItem) => void;
  data: MediaItem[] | undefined;
  loading: boolean;
  error: boolean;
  retry: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const count = Object.keys(picked).length;
  return (
    <StepShell
      n={3}
      heading="Pick a few titles you like"
      sub="We'll add them to your list so we can recommend things you'll actually love."
      wide
    >
      {loading && <RowSkeleton title="Popular right now" count={12} portrait />}
      {error && (
        <ErrorState
          title="Couldn't load titles"
          message="Check your connection and try again."
          onRetry={retry}
        />
      )}
      {!loading && !error && data && (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3">
          {data.slice(0, 24).map((item) => {
            const k = `${item.type}-${item.id}`;
            const selected = !!picked[k];
            return (
              <button
                key={k}
                onClick={() => togglePick(item)}
                aria-pressed={selected}
                aria-label={`${selected ? "Remove" : "Add"} ${item.title}`}
                className={`relative aspect-[2/3] rounded-lg overflow-hidden group transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--brand)]/40 ${
                  selected ? "scale-[0.97]" : "hover:scale-[1.03]"
                }`}
              >
                {item.poster && (
                  <img
                    src={img(item.poster, "w300") || item.poster}
                    alt={item.title}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}
                {!item.poster && (
                  <div className="absolute inset-0 bg-white/[0.04] grid place-items-center text-xs text-white/60 px-2 text-center">
                    {item.title}
                  </div>
                )}
                <div
                  className={`absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent transition-opacity ${selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
                />
                <span className="absolute bottom-1.5 left-2 right-2 text-xs font-semibold truncate text-white opacity-0 group-hover:opacity-100">
                  {item.title}
                </span>
                {selected && (
                  <span className="absolute top-1.5 right-1.5 grid place-items-center w-6 h-6 rounded-full bg-[var(--brand)] shadow">
                    <Check size={15} strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-7 max-w-[460px] mx-auto">
        <PrimaryButton onClick={onNext}>
          Continue {count > 0 && <span className="opacity-90">({count})</span>}{" "}
          <ArrowRight size={18} />
        </PrimaryButton>
        <button
          onClick={onSkip}
          className="mt-3 w-full text-center text-[15px] text-white/60 hover:text-white hover:underline focus-visible:outline-none focus-visible:underline"
        >
          Skip this step <SkipForward size={13} className="inline -mt-0.5" />
        </button>
      </div>
    </StepShell>
  );
}

function StepProfile({
  profileName,
  onProfileName,
  avatar,
  onAvatar,
  saving,
  onFinish,
}: {
  profileName: string;
  onProfileName: (v: string) => void;
  avatar: string;
  onAvatar: (v: string) => void;
  saving: boolean;
  onFinish: () => void;
}) {
  return (
    <StepShell n={4} heading="Create your profile" sub="You can add more profiles later.">
      <div className="grid sm:grid-cols-[auto_1fr] gap-8 sm:gap-10 items-start">
        {/* Left — big avatar + name under it */}
        <div className="flex flex-col items-center gap-4 w-32 sm:w-40 sm:-ml-3 mx-auto sm:mx-0">
          <div className="relative w-32 h-32 sm:w-40 sm:h-40 rounded-md bg-[var(--brand)] grid place-items-center shadow-xl border border-white/10 overflow-hidden">
            {renderAvatar(avatar, avatar?.startsWith("img:") ? 160 : 64)}
          </div>
          <div className="w-full text-center">
            <label className="block text-[13px] font-medium text-white/80 mb-1.5 text-center">
              Profile name
            </label>
            <input
              value={profileName}
              onChange={(e) => onProfileName(e.target.value)}
              maxLength={40}
              placeholder="e.g. Alex"
              className="w-full h-12 px-3.5 rounded-lg bg-white/[0.06] border border-white/15 text-white placeholder:text-white/40 text-[15px] text-center outline-none focus:border-[var(--brand)] focus:ring-[3px] focus:ring-[var(--brand)]/15 transition"
            />
          </div>
        </div>

        {/* Right — avatar picker (thumbs only; icon avatars are legacy) */}
        <div className="min-w-0">
          <PosterAvatarPicker current={avatar} onPick={onAvatar} />
        </div>
      </div>

      <div className="mt-8">
        <PrimaryButton onClick={onFinish} disabled={saving || !profileName.trim()}>
          {saving ? "Setting up…" : "Start Watching"}
          {!saving && <ArrowRight size={18} />}
        </PrimaryButton>
      </div>
    </StepShell>
  );
}
