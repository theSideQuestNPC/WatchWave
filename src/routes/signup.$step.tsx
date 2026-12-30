import { mergeGuestDataIntoActiveProfile } from "@/lib/storage";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
// HALLOWEEN
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Smartphone,
  Tv,
} from "lucide-react";
import { AuthPosterWall } from "@/components/AuthPageView";
import { APP_LINKS } from "@/components/AppDownloadModal";
import { WatchWaveLogo } from "@/components/WatchWaveLogo";
import { api } from "@/lib/api";
import { useQuery } from "@/lib/dataFetch";
import { useAuth } from "@/lib/authContext";
import { profileDb, markProfilePickedInRuntime, setActiveId } from "@/lib/profileDb";
import { takePostProfilePath } from "@/lib/postProfileRedirect";
import { setProfilePin } from "@/lib/profileDb";
import { hasSignedInAccount } from "@/lib/signupAccount";
import { saveSignupPin } from "@/lib/signupPin";
import { setOnboardingGenres } from "@/lib/onboardingPreferences";
import { EXTRA_PROFILE_AVATARS, thumbsAvatarUrl } from "@/lib/profileAvatarOptions";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeName } from "@/lib/sanitize";
import { friendlyError } from "@/lib/errors";

export const Route = createFileRoute("/signup/$step")({
  head: () => ({
    meta: [
      { title: "Create your account | WatchWave" },
      {
        name: "description",
        content: "Create your WatchWave account and set up your viewing profile.",
      },
      { property: "og:title", content: "Create your account | WatchWave" },
      {
        property: "og:description",
        content: "Create your WatchWave account and set up your viewing profile.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignupFlow,
});

const STEPS = [
  "welcome",
  "name",
  "email",
  "password",
  "profile",
  "genres",
  "downloads",
  "done",
] as const;
type Step = (typeof STEPS)[number];

const SLIDES = [
  ["Free movies. All of them.", "Thousands of blockbusters and hidden gems, on us."],
  ["Free anime, sub and dub.", "Fresh simulcasts and every classic series."],
  ["Free everything.", "Movies, TV, and anime. No card. No catch."],
  ["Download and go.", "Save titles to watch offline, anywhere."],
  ["Pick up where you left off.", "Continue watching on every device."],
  ["And so much more.", "Watchlists, family profiles, and a feed made for you."],
];

const GENRES = [
  "Action",
  "Anime",
  "Comedy",
  "Drama",
  "Sci-fi",
  "Thriller",
  "Romance",
  "Horror",
  "Fantasy",
  "Crime",
  "Documentary",
  "Animation",
];
const AVATARS = [
  ...["Ruby", "Sky", "Gold", "Violet", "Mint", "Rose", "Slate"].map((name) => ({
    name,
    url: thumbsAvatarUrl(name),
  })),
  ...EXTRA_PROFILE_AVATARS,
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getUsernameBase(name: string, email: string) {
  const cleanedName = sanitizeName(name)
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
  const emailName =
    email
      .split("@")[0]
      ?.toLowerCase()
      .replace(/[^a-z0-9_]/g, "") ?? "";
  return (cleanedName || emailName || "watchwaveuser").slice(0, 16);
}

function MockupSlot() {
  return (
    <div className="signup-mockup-slot">
      <img src="/images/mockup.png" alt="WatchWave app mockup" loading="lazy" decoding="async" />
    </div>
  );
}

function EmailPosterFan() {
  const featured = useQuery({
    queryKey: ["signup-email-featured-posters"],
    queryFn: () => api.signupFeaturedMedia(),
  });
  const picks = [
    { type: "movie", label: "#1 Movie", position: "left" },
    { type: "tv", label: "#1 TV", position: "center" },
    { type: "anime", label: "#1 Anime", position: "right" },
  ] as const;

  return (
    <div
      className="signup-mockup-slot signup-poster-fan-slot"
      role="img"
      aria-label="Top movie, TV, and anime picks"
    >
      <div className="signup-poster-fan">
        {picks.map((pick) => {
          const item = featured.data?.find((title) => title.type === pick.type);
          return (
            <div className={`signup-poster-fan-card is-${pick.position}`} key={pick.type}>
              {item?.poster && (
                <img
                  src={item.poster}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  decoding="async"
                  width="220"
                  height="330"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              )}
              <span aria-hidden="true">{pick.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StepCard({ children }: { children: React.ReactNode }) {
  return <div className="signup-step-card">{children}</div>;
}

function SignupFlow() {
  const { step: rawStep } = Route.useParams();
  const step: Step = STEPS.includes(rawStep as Step) ? (rawStep as Step) : "welcome";
  const stepIndex = STEPS.indexOf(step);
  const navigate = useNavigate();
  const { user, loading: authLoading, signUp, checkUsernameAvailable } = useAuth();
  const [slide, setSlide] = useState(0);
  const [drag, setDrag] = useState(0);
  const dragStart = useRef<number | null>(null);
  const wheelLocked = useRef(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [avatarIndex, setAvatarIndex] = useState(Math.floor(AVATARS.length / 2));
  const avatarArcRef = useRef<HTMLDivElement | null>(null);
  const [profileName, setProfileName] = useState("");
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pin, setPin] = useState("");
  const savedPin = useRef<string | null>(null);
  const [kids, setKids] = useState(false);
  const [genres, setGenres] = useState<string[]>([]);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wiping, setWiping] = useState(false);
  useEffect(() => {
    if (step === "welcome") return;
    // A guest's placeholder name must not prefill a real account.
    if (!hasSignedInAccount(user)) return;
    if (user?.email && !email) setEmail(user.email);
    if (user?.username && !name) {
      setName(user.username);
      setProfileName(user.username);
    }
  }, [step, user, email, name]);

  // Profile and genre steps save to an account, so a guest or signed-out
  // visitor who opens them directly starts sign-up from the beginning.
  useEffect(() => {
    if (authLoading || hasSignedInAccount(user)) return;
    if (step !== "profile" && step !== "genres") return;
    void navigate({ to: "/signup/$step", params: { step: "welcome" }, replace: true });
  }, [authLoading, user, step, navigate]);

  useLayoutEffect(() => {
    if (window.innerWidth > 760) return;
    const arc = avatarArcRef.current;
    const selected = arc?.querySelector<HTMLElement>(".signup-avatar.is-selected");
    if (!arc || !selected) return;
    arc.scrollLeft = selected.offsetLeft - (arc.clientWidth - selected.offsetWidth) / 2;
  }, [avatarIndex, step]);

  useEffect(() => {
    if (step !== "welcome") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") setSlide((current) => Math.max(0, current - 1));
      if (event.key === "ArrowRight")
        setSlide((current) => Math.min(SLIDES.length - 1, current + 1));
    };
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= 18 || wheelLocked.current) return;
      event.preventDefault();
      setSlide((current) =>
        Math.max(0, Math.min(SLIDES.length - 1, current + (event.deltaX > 0 ? 1 : -1))),
      );
      wheelLocked.current = true;
      window.setTimeout(() => {
        wheelLocked.current = false;
      }, 650);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
    };
  }, [step]);

  const moveTo = (next: Step) => {
    setError("");
    void navigate({ to: "/signup/$step", params: { step: next } });
  };

  const valid =
    step === "welcome" || step === "downloads" || step === "done"
      ? true
      : step === "name"
        ? !!name.trim()
        : step === "email"
          ? EMAIL_RE.test(email.trim())
          : step === "password"
            ? password.length >= 8 && password === confirmPassword
            : step === "profile"
              ? !!profileName.trim() && (!pinEnabled || /^\d{4}$/.test(pin))
              : step === "genres"
                ? genres.length >= 3
                : true;

  const createAccount = async () => {
    // Guests have a local session only, so they still need a real account.
    if (hasSignedInAccount(user)) {
      moveTo("profile");
      return;
    }
    const base = getUsernameBase(name, email);
    let username = "";
    for (let attempt = 0; attempt < 12; attempt++) {
      const suffix = attempt === 0 ? "" : String(attempt + 1);
      const candidate = `${base.slice(0, 20 - suffix.length)}${suffix}`;
      if (await checkUsernameAvailable(candidate)) {
        username = candidate;
        break;
      }
    }
    if (!username) throw new Error("Couldn't create a username. Try a different name.");
    await signUp(email.trim(), password, username);
    moveTo("profile");
  };

  const saveProfile = async () => {
    const existingProfile = profileId ? profileDb.find(profileId) : undefined;
    // Only the successful PIN operation may change hasPin. In particular,
    // a new row must not claim it has a PIN before one has been set.
    const values = {
      name: sanitizeName(profileName) || "Me",
      avatar: `img:${AVATARS[avatarIndex].url ?? avatarUrl(AVATARS[avatarIndex].name)}`,
      kids,
      hasPin: existingProfile?.hasPin ?? false,
    };
    const profile = existingProfile
      ? profileDb.upsertLocal({ ...existingProfile, ...values, updatedAt: Date.now() })
      : profileDb.insert(values);
    if (!profileId) setProfileId(profile.id);
    setActiveId(profile.id);
    mergeGuestDataIntoActiveProfile();
    markProfilePickedInRuntime();
    await profileDb.pushCloud(profile);
    savedPin.current = await saveSignupPin(
      profile.id,
      pinEnabled,
      pin,
      savedPin.current,
      setProfilePin,
    );
    moveTo("downloads");
  };

  const saveGenrePreferences = async () => {
    if (user?.uid) setOnboardingGenres(user.uid, genres);
    await supabase.auth.updateUser({
      data: {
        watchwave_onboarding: {
          name: sanitizeName(name),
          profileName: sanitizeName(profileName),
          kids,
          genres,
          completedAt: new Date().toISOString(),
        },
      },
    });
    moveTo("done");
  };

  const advance = async () => {
    setError("");
    setBusy(true);
    try {
      if (step === "welcome") moveTo("name");
      else if (step === "name") {
        setProfileName(name);
        moveTo("email");
      } else if (step === "email") moveTo("password");
      else if (step === "password") await createAccount();
      else if (step === "profile") await saveProfile();
      else if (step === "genres") {
        await saveGenrePreferences();
        moveTo("downloads");
      } else if (step === "downloads") moveTo("done");
      else {
        setWiping(true);
        window.setTimeout(() => {
          // Sign-up can interrupt a shared link — finish there, not on home.
          void navigate({ to: takePostProfilePath() });
        }, 1200);
      }
    } catch (cause) {
      setError(friendlyError(cause, "Couldn't save that step. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const back = () => {
    if (stepIndex > 0) moveTo(STEPS[stepIndex - 1]);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragStart.current = event.clientX;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragStart.current === null) return;
    setDrag(Math.max(-120, Math.min(120, event.clientX - dragStart.current)));
  };
  const onPointerUp = () => {
    if (dragStart.current !== null && Math.abs(drag) >= 60) {
      setSlide((current) =>
        Math.max(0, Math.min(SLIDES.length - 1, current + (drag < 0 ? 1 : -1))),
      );
    }
    dragStart.current = null;
    setDrag(0);
  };

  const pageClass = `${wiping ? "signup-overlay signup-overlay-wiping" : "signup-overlay"} ${step === "profile" ? "signup-overlay-profile" : ""} ${step === "downloads" ? "signup-overlay-downloads" : ""}`;
  return (
    <div
      className={`signup-page ${step === "done" ? "signup-page-done" : ""} ${step === "profile" ? "signup-page-profile" : ""} ${step === "downloads" ? "signup-page-downloads" : ""}`}
    >
      {step !== "done" && <AuthPosterWall step={stepIndex + 1} welcome={step === "welcome"} />}
      <div className={pageClass}>
        {step !== "done" && (
          <header className="signup-header">
            <Link to="/" aria-label="WatchWave home">
              <WatchWaveLogo alt="WatchWave" className="pointer-events-none" />
            </Link>
            <Link to="/auth" className="signup-signin">
              Sign in
            </Link>
          </header>
        )}

        <main
          className={`signup-main ${step === "welcome" ? "signup-main-welcome" : ""} ${step === "done" ? "signup-main-done" : ""} ${step === "profile" ? "signup-main-profile" : ""} ${step === "downloads" ? "signup-main-downloads" : ""}`}
        >
          {step === "welcome" && (
            <section
              className="signup-welcome"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              style={{ touchAction: "pan-y" }}
            >
              <div
                key={slide}
                className="signup-slide"
                style={{ "--drag-x": `${drag}px` } as CSSProperties}
              >
                <h1>{SLIDES[slide][0]}</h1>
                <p>{SLIDES[slide][1]}</p>
              </div>
            </section>
          )}

          {step === "name" && (
            <SplitStep>
              <StepCard>
                <h1>What should we call you?</h1>
                <p className="signup-muted">Your name helps make WatchWave yours.</p>
                <input
                  className="signup-input"
                  value={name}
                  maxLength={40}
                  autoComplete="name"
                  placeholder="Your name"
                  onChange={(event) => setName(event.target.value)}
                />
              </StepCard>
            </SplitStep>
          )}

          {step === "email" && (
            <SplitStep mockup={<EmailPosterFan />}>
              <StepCard>
                <h1>Ready to watch? Enter your email.</h1>
                <p className="signup-muted">We’ll use this to create and protect your account.</p>
                <input
                  className="signup-input"
                  type="email"
                  value={email}
                  autoComplete="email"
                  placeholder="Email address"
                  onChange={(event) => setEmail(event.target.value)}
                />
              </StepCard>
            </SplitStep>
          )}

          {step === "password" && (
            <div className="signup-split signup-split-password">
              <StepCard>
                <h1>Create a password</h1>
                <p className="signup-muted">Your email: {email}</p>
                <input
                  className="signup-input"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  placeholder="Password"
                  onChange={(event) => setPassword(event.target.value)}
                />
                <input
                  className="signup-input signup-input-spaced"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  placeholder="Confirm password"
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
                {password && password.length < 8 && (
                  <p className="signup-error">Use at least 8 characters.</p>
                )}
                {confirmPassword && password !== confirmPassword && (
                  <p className="signup-error">Passwords don’t match.</p>
                )}
              </StepCard>
              <div className="signup-benefits">
                {[
                  ["Free, no card needed", "Start watching without a payment method."],
                  ["Every device, one account", "Pick up wherever you left off."],
                  ["Your list travels with you", "Your favorites stay in sync."],
                ].map(([title, detail]) => (
                  <div className="signup-benefit" key={title}>
                    <span>
                      <Check size={18} />
                    </span>
                    <div>
                      <strong>{title}</strong>
                      <p>{detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === "profile" && (
            <section className="signup-centered">
              <h1>Choose your profile</h1>
              <div
                className="signup-avatar-arc"
                ref={avatarArcRef}
                role="group"
                aria-label="Choose an avatar"
              >
                {AVATARS.map((avatar, index) => {
                  const offset =
                    ((index - avatarIndex + AVATARS.length + Math.floor(AVATARS.length / 2)) %
                      AVATARS.length) -
                    Math.floor(AVATARS.length / 2);
                  const selected = offset === 0;
                  return (
                    <button
                      type="button"
                      key={avatar.name}
                      className={`signup-avatar ${selected ? "is-selected" : ""}`}
                      data-avatar-offset={offset}
                      style={
                        {
                          "--avatar-y": `${offset * offset * 4}px`,
                          "--avatar-rotate": `${offset * 3}deg`,
                          "--avatar-scale": selected ? 1.2 : 0.9,
                          "--avatar-opacity":
                            Math.abs(offset) <= 4 ? 1 - Math.abs(offset) * 0.12 : 0,
                          "--avatar-z": 10 - Math.abs(offset),
                        } as CSSProperties
                      }
                      onClick={() => setAvatarIndex(index)}
                      aria-label={`Choose ${avatar.name} avatar`}
                      aria-pressed={selected}
                    >
                      <img src={avatar.url ?? avatarUrl(avatar.name)} alt="" />
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="signup-arc-arrow signup-arc-left"
                  onClick={() =>
                    setAvatarIndex((index) => (index + AVATARS.length - 1) % AVATARS.length)
                  }
                  aria-label="Previous avatar"
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  className="signup-arc-arrow signup-arc-right"
                  onClick={() => setAvatarIndex((index) => (index + 1) % AVATARS.length)}
                  aria-label="Next avatar"
                >
                  <ChevronRight />
                </button>
              </div>
              <div className="signup-profile-form">
                <input
                  className="signup-input"
                  value={profileName}
                  placeholder="Name your profile"
                  maxLength={24}
                  onChange={(event) => setProfileName(event.target.value)}
                />
                <label className="signup-check-row">
                  <input
                    type="checkbox"
                    checked={pinEnabled}
                    onChange={(event) => setPinEnabled(event.target.checked)}
                  />{" "}
                  Add a PIN
                </label>
                {pinEnabled && (
                  <div className="signup-pin-boxes">
                    <input
                      className="signup-input"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={pin}
                      maxLength={4}
                      placeholder="4-digit PIN"
                      onChange={(event) =>
                        setPin(event.target.value.replace(/\D/g, "").slice(0, 4))
                      }
                    />
                  </div>
                )}
                <label className="signup-check-row">
                  <input
                    type="checkbox"
                    checked={kids}
                    onChange={(event) => setKids(event.target.checked)}
                  />{" "}
                  Kids profile
                </label>
              </div>
            </section>
          )}

          {step === "downloads" && (
            <section className="signup-centered signup-downloads">
              <h1>Take WatchWave anywhere</h1>
              <p className="signup-muted">Download the app and keep watching, even offline.</p>
              <div className="signup-download-grid">
                {[
                  {
                    title: "Windows PC",
                    detail: "Windows 10 and later",
                    Icon: Monitor,
                    soon: false,
                    href: APP_LINKS.desktop,
                  },
                  {
                    title: "Android phone",
                    detail: "Android 8.0 and later",
                    Icon: Smartphone,
                    soon: false,
                    href: APP_LINKS.android,
                  },
                  {
                    title: "Android TV",
                    detail: "Fire TV and Google TV",
                    Icon: Tv,
                    soon: true,
                    href: "",
                  },
                ].map(({ title, detail, Icon, soon, href }) => (
                  <article className="signup-download-card" key={title}>
                    {soon && <span className="signup-coming">Coming soon</span>}
                    <div className="signup-download-art" aria-hidden="true">
                      <Icon size={48} strokeWidth={1.4} />
                    </div>
                    <h2>{title}</h2>
                    <p>{detail}</p>
                    {!soon && (
                      <a
                        className="signup-download-button"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Download
                      </a>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {step === "genres" && (
            <section className="signup-genre-layout">
              <div>
                <h1>What do you love to watch?</h1>
                <p className="signup-muted">
                  Pick at least 3. They shape your home screen and your match score.
                </p>
                <div className="signup-genre-grid">
                  {GENRES.map((genre) => {
                    const selected = genres.includes(genre);
                    return (
                      <button
                        type="button"
                        key={genre}
                        className={`signup-genre-chip ${selected ? "is-selected" : ""}`}
                        aria-pressed={selected}
                        onClick={() =>
                          setGenres((current) =>
                            selected
                              ? current.filter((item) => item !== genre)
                              : [...current, genre],
                          )
                        }
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {step === "done" && (
            <section className="signup-done-screen">
              <img
                className="signup-done-avatar"
                src={AVATARS[avatarIndex].url ?? avatarUrl(AVATARS[avatarIndex].name)}
                alt=""
              />
              <p className="signup-done-name">{profileName || name}</p>
              <h1>You’re all set.</h1>
              <p className="signup-muted">
                Your matches are tuned for movies, TV shows, and anime.
              </p>
              <p className="signup-done-genres">
                {genres.join(" · ") || "Popular picks across every genre"}
              </p>
              <button
                type="button"
                className="signup-continue signup-done-continue"
                disabled={busy}
                onClick={() => void advance()}
              >
                <span>{busy ? "Please wait…" : "Start bingeing"}</span>
                <ArrowRight size={20} />
              </button>
            </section>
          )}
          {error && (
            <p className="signup-flow-error" role="alert">
              {error}
            </p>
          )}
        </main>

        {step !== "done" && (
          <OnboardingDock
            step={step}
            slide={slide}
            busy={busy}
            valid={valid}
            onContinue={() => void advance()}
            onBack={back}
          />
        )}
      </div>
    </div>
  );
}

function avatarUrl(seed: string) {
  return thumbsAvatarUrl(seed);
}

function SplitStep({
  children,
  mockup = <MockupSlot />,
}: {
  children: React.ReactNode;
  mockup?: React.ReactNode;
}) {
  return (
    <div className="signup-split">
      {mockup}
      {children}
    </div>
  );
}

function OnboardingDock({
  step,
  slide,
  busy,
  valid,
  onContinue,
  onBack,
}: {
  step: Step;
  slide: number;
  busy: boolean;
  valid: boolean;
  onContinue: () => void;
  onBack: () => void;
}) {
  const label =
    step === "welcome" ? "Get started" : step === "name" ? "Continue signing up" : "Continue";
  return (
    <div
      className={`signup-dock ${step === "profile" ? "signup-dock-profile" : ""} ${step === "downloads" ? "signup-dock-downloads" : ""}`}
    >
      {step === "welcome" ? (
        <div className="signup-slide-dots">
          {SLIDES.map((_, index) => (
            <span key={index} className={index === slide ? "is-active" : ""} />
          ))}
        </div>
      ) : (
        <div className="signup-progress">
          {Array.from({ length: STEPS.length - 1 }, (_, index) => (
            <span key={index} className={index < STEPS.indexOf(step) ? "is-complete" : ""} />
          ))}
        </div>
      )}
      <button
        type="button"
        className="signup-continue"
        disabled={busy || !valid}
        onClick={onContinue}
      >
        {busy ? "Please wait…" : label}
      </button>
      {step !== "welcome" && (
        <button type="button" className="signup-back" onClick={onBack}>
          <ArrowLeft size={14} /> Back
        </button>
      )}
    </div>
  );
}
