import {
  Outlet,
  createRootRoute,
  HeadContent,
  Scripts,
  Link,
  useRouter,
  useRouterState,
  useNavigate,
} from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

import appCss from "../styles.css?url";
import { Navbar } from "@/components/Navbar";
import { TvSidebar, isTvTopLevel } from "@/components/TvSidebar";
import { focusTvSidebar, isTvBackKey } from "@/lib/spatialNav";
import { Footer } from "@/components/Footer";
import {
  useActiveProfile,
  profileDb,
  isHydrating,
  hasPickedProfileInRuntime,
} from "@/lib/profileDb";
import { AuthProvider, useAuth } from "@/lib/authContext";
import { rememberPostProfilePath } from "@/lib/postProfileRedirect";
import { Toaster } from "@/components/ui/sonner";
const Analytics = lazy(() =>
  import("@vercel/analytics/react").then((m) => ({ default: m.Analytics })),
);
import { notify } from "@/lib/notify";
import { installAndroidTopFallback } from "@/lib/safeAreaFallback";
import { useSyncAutoLandscapeToNative } from "@/lib/playerPreferences";
import { isPermissionDenied } from "@/lib/errors";
import { useExperimentalFeatures } from "@/lib/experimentalFeatures";
const SignInPrompt = lazy(() =>
  import("@/components/SignInPrompt").then((m) => ({ default: m.SignInPrompt })),
);
import { DisplayModeProvider, useDisplayMode } from "@/lib/displayMode";
import { CardStyleProvider } from "@/lib/cardStyle";
const installGlobalErrorTracking = () =>
  import("@/lib/errorTracking").then((m) => m.installGlobalErrorTracking());
const installAdGuard = () => import("@/lib/adGuard").then((m) => m.installAdGuard());
import { TopProgressBar } from "@/components/TopProgressBar";
import {
  TitleModalProvider,
  useTitleModalActions,
  useTitleModalState,
} from "@/lib/titleModalContext";
import { TitleModal } from "@/components/TitleModal";
import { ContinuousAmbient, ContinuousAmbientScope } from "@/components/ContinuousAmbient";
import { ContextActions } from "@/components/ContextActions";
import { ChristmasBackground } from "@/components/ChristmasBackground";
import { ChristmasSnow } from "@/components/ChristmasSnow";
import { WatchWaveLogo } from "@/components/WatchWaveLogo";

const LazyAuthPage = lazy(() =>
  import("@/components/AuthPageView").then((module) => ({ default: module.AuthPage })),
);
const LazyDiscordInviteModal = lazy(() =>
  import("@/components/DiscordInviteModal").then((module) => ({
    default: module.DiscordInviteModal,
  })),
);
const LazyHomeBackground = lazy(() =>
  import("@/routes/index").then((module) => {
    const component = module.Route.options.component;
    if (!component) throw new Error("The Home route component is unavailable.");
    return { default: component };
  }),
);

const tvFocusByPath = new Map<string, string>();

function tvFocusIdentity(element: HTMLElement): string | null {
  if (element.dataset.tvFocusKey) return `key:${element.dataset.tvFocusKey}`;
  if (element.id) return `id:${element.id}`;
  if (element.getAttribute("href")) return `href:${element.getAttribute("href")}`;
  if (element.getAttribute("aria-label")) return `label:${element.getAttribute("aria-label")}`;
  return null;
}

/**
 * Vercel's script posts to `/_vercel/insights/view`, which only exists on a
 * Vercel deployment; rendering it on a local build logs a 404 on every load.
 */
function VercelAnalytics() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    // The app is hosted on Cloud, not Vercel. Only opt in on a Vercel host.
    setEnabled(import.meta.env.PROD && window.location.hostname.endsWith(".vercel.app"));
  }, []);
  if (!enabled) return null;
  return (
    <Suspense fallback={null}>
      <Analytics />
    </Suspense>
  );
}

function TitleModalMount() {
  const { active } = useTitleModalState();
  return active ? <TitleModal /> : null;
}

function NotFoundComponent() {
  return (
    <div className="min-h-screen grid place-items-center bg-black text-white px-4">
      <div className="text-center">
        <h1 className="text-7xl md:text-8xl font-display font-bold text-[var(--brand)]">404</h1>
        <p className="mt-3 text-white/70">Lost in the multiverse of streams.</p>
        <Link
          to="/"
          className="inline-block mt-6 bg-white text-black px-6 py-2 rounded font-semibold"
        >
          Go Home
        </Link>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const autoRetryKey = `ww_auto_retry_${path}`;
  const lastAutoRetry =
    typeof window !== "undefined" ? Number(window.sessionStorage.getItem(autoRetryKey) || 0) : 0;
  // Every page gets one silent retry before the error screen appears, so a
  // brief first-load hiccup never flashes "Try Again".
  const shouldAutoRetry = typeof window !== "undefined" && Date.now() - lastAutoRetry > 10_000;
  // A page file that no longer exists (the site was updated while this tab
  // was open) can only be recovered by loading the new version.
  const staleBuild =
    /dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError/i.test(
      String((error as Error | undefined)?.message ?? error),
    );

  useEffect(() => {
    console.error("[pf] route error", error);
  }, [error]);

  useEffect(() => {
    if (!shouldAutoRetry) return;
    window.sessionStorage.setItem(autoRetryKey, String(Date.now()));
    if (staleBuild) {
      window.location.reload();
      return;
    }
    void router.invalidate();
    reset();
  }, [autoRetryKey, reset, router, shouldAutoRetry, staleBuild]);

  if (shouldAutoRetry) {
    return (
      <div className="min-h-screen grid place-items-center bg-black text-white px-4">
        <div className="h-10 w-10 rounded-full border-2 border-white/20 border-t-[var(--brand)] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen grid place-items-center bg-black text-white px-4">
      <div className="text-center max-w-md">
        <h1 className="text-3xl font-display font-bold">Something went wrong</h1>
        <p className="mt-2 text-white/60 text-sm">
          Give it another try — if it keeps happening, refresh the page.
        </p>
        <button
          onClick={() => {
            router.invalidate();
            reset();
          }}
          className="mt-6 bg-[var(--brand)] px-6 py-2 rounded font-semibold focus-visible:ring-4 focus-visible:ring-white"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "WatchWave — Movies, Shows, Anime, Live TV & Sports" },
      {
        name: "description",
        content: "Movies, shows, anime, live TV and sports in one place with no ads.",
      },
      { name: "theme-color", content: "#000000" },
      { name: "google-site-verification", content: "tz06LttyiqHKB-GS2RUlGGsxVJMYwpJBm33GfQVabpQ" },
      { property: "og:title", content: "WatchWave — Movies, Shows, Anime, Live TV & Sports" },
      {
        property: "og:description",
        content: "Movies, shows, anime, live TV and sports in one place with no ads.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "WatchWave" },
      { name: "twitter:title", content: "WatchWave — Movies, Shows, Anime, Live TV & Sports" },
      {
        name: "twitter:description",
        content: "Movies, shows, anime, live TV and sports in one place with no ads.",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "WatchWave",
          url: "https://watchwave.pro",
          description: "Movies, shows, anime, live TV and sports in one place with no ads.",
        }),
      },
    ],
    links: [
      { rel: "preload", href: appCss, as: "style" },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", sizes: "64x64", href: "/favicon.png" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/assets/icon-32.png" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/assets/icon-192.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/assets/icon-180.png" },
      { rel: "preconnect", href: "https://image.tmdb.org" },
      { rel: "dns-prefetch", href: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev" },
      { rel: "dns-prefetch", href: "https://vidbolt.pro" },
      { rel: "dns-prefetch", href: "https://embed.filmu.in" },
      { rel: "dns-prefetch", href: "https://peachify.pro" },
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent as unknown as import("@tanstack/react-router").ErrorRouteComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body className="bg-black text-white">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const PUBLIC_PATHS = new Set(["/privacy", "/terms", "/disclaimer", "/faq", "/reset-password"]);

type GateDecision =
  | "allow"
  | "wait"
  | "home-skeleton"
  | "auth"
  | "auth-error"
  | "to-auth"
  | "to-profiles"
  | "to-onboarding";

function useGateDecision(path: string): GateDecision {
  const profile = useActiveProfile();
  const { user, loading, startupError } = useAuth();
  const routerLoading = useRouterState({ select: (state) => state.isLoading });
  const [hydrating, setHydrating] = useState(() => isHydrating());
  const [clientReady, setClientReady] = useState(false);

  useEffect(() => {
    setClientReady(true);
    installAndroidTopFallback();
  }, []);

  useEffect(() => {
    const onStart = () => setHydrating(true);
    const onDone = () => setHydrating(false);
    window.addEventListener("pf-hydrate-start", onStart);
    window.addEventListener("pf-hydrate-done", onDone);
    return () => {
      window.removeEventListener("pf-hydrate-start", onStart);
      window.removeEventListener("pf-hydrate-done", onDone);
    };
  }, []);

  if (path === "/auth" || path.startsWith("/signup/") || PUBLIC_PATHS.has(path)) return "allow";
  if (!clientReady) return "home-skeleton";
  if (startupError) return "auth-error";
  if (routerLoading && !hasPickedProfileInRuntime()) return "home-skeleton";

  if (path === "/profiles" || path === "/onboarding") {
    if (loading) return "wait";
    if (!user) return "to-auth";
    if (path === "/profiles" && hydrating && profileDb.all().length === 0) return "home-skeleton";
    return "allow";
  }

  if (loading) return "home-skeleton";
  if (!user) return path === "/" ? "auth" : "to-auth";
  if (!profile) {
    if (hasPickedProfileInRuntime()) return "wait";
    if (hydrating) return path === "/" ? "home-skeleton" : "wait";
    const hasAny = typeof window !== "undefined" && (profileDb.all()?.length ?? 0) > 0;
    return hasAny ? "to-profiles" : "to-onboarding";
  }
  return "allow";
}

function ProfileGate() {
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const decision = useGateDecision(path);

  useEffect(() => {
    if (decision === "to-auth") {
      rememberPostProfilePath(path);
      navigate({ to: "/auth", replace: true });
      return;
    }
    if (decision === "to-profiles" || decision === "to-onboarding") {
      rememberPostProfilePath(path);
      navigate({
        to: decision === "to-profiles" ? "/profiles" : "/onboarding",
        replace: true,
      });
    }
  }, [decision, navigate, path]);

  return null;
}

function HydrateFailureWatcher() {
  useEffect(() => {
    installGlobalErrorTracking();
    installAdGuard();
  }, []);
  useEffect(() => {
    const h = (e: Event) => {
      const detail = (e as CustomEvent).detail as { ok: boolean; error?: unknown } | undefined;
      if (!detail || detail.ok) return;
      if (detail.error && isPermissionDenied(detail.error)) return;
      notify.error("Couldn't load your data. Check your connection and try again.", detail.error, {
        action: {
          label: "Retry",
          onClick: () => {
            void (profileDb as unknown as { retryHydrate?: () => Promise<void> }).retryHydrate?.();
          },
        },
      });
    };
    window.addEventListener("pf-hydrate", h);
    return () => window.removeEventListener("pf-hydrate", h);
  }, []);

  return null;
}

function ProfilePickerSkeleton() {
  return (
    <main
      role="status"
      aria-label="Loading profile selection"
      aria-busy="true"
      className="fixed inset-0 z-[500] h-dvh overflow-hidden bg-black text-white"
    >
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[55%] md:block">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_72%_38%,rgba(255,255,255,0.04),transparent_48%)]" />
        <div className="absolute inset-0 bg-gradient-to-r from-black via-black/50 to-black/10" />
      </div>
      <div className="relative z-10 grid h-dvh place-items-center overflow-hidden px-4 py-6 md:py-10">
        <div className="flex h-full w-full max-w-6xl flex-col md:max-w-[560px] md:justify-self-start md:pl-[7vw]">
          <div className="mb-2 shrink-0 pl-9 md:pl-1">
            <WatchWaveLogo
              alt="WATCHWAVE"
              className="watchwave-wordmark-image profile-picker-wordmark"
            />
            <div className="profile-picker-heading mt-2 text-sm font-semibold tracking-wide text-white/50">
              Choose a Profile
            </div>
          </div>
          <div className="relative min-h-0 flex-1" aria-hidden="true">
            <div className="absolute inset-0 overflow-hidden pb-2 pl-9 pt-[clamp(1.25rem,3dvh,2rem)] md:pl-0">
              <div className="flex flex-col items-start gap-[clamp(0.875rem,2.6dvh,1.25rem)] md:gap-[clamp(1.25rem,3.4dvh,2rem)]">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="relative">
                    <div className="w-[clamp(4.25rem,12dvh,6rem)] h-[clamp(4.25rem,12dvh,6rem)] md:w-[clamp(5.25rem,16dvh,7.5rem)] md:h-[clamp(5.25rem,16dvh,7.5rem)] rounded-lg border border-white/[0.08] bg-white/[0.035]" />
                    <div className="absolute left-[calc(100%+1rem)] md:left-[calc(100%+1.25rem)] top-1/2 -translate-y-1/2 h-[clamp(1rem,2.4dvh,1.25rem)] w-[clamp(4.5rem,26vw,7rem)] md:h-[clamp(1.4rem,3.2dvh,1.5rem)] md:w-40 rounded bg-white/[0.045]" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function AuthStartupError() {
  const { retryStartup } = useAuth();
  return (
    <main className="grid min-h-screen place-items-center bg-black px-6 text-white">
      <section role="alert" className="w-full max-w-md text-center">
        <h1 className="text-2xl font-bold">Couldn't verify your sign-in</h1>
        <p className="mt-3 text-sm leading-6 text-white/65">
          Your saved sign-in wasn't cleared. Retry the check, or open the sign-in page if you want
          to use another account.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={retryStartup}
            className="rounded-lg bg-white px-5 py-2.5 font-semibold text-black transition-colors hover:bg-white/85"
          >
            Retry
          </button>
          <Link
            to="/auth"
            className="rounded-lg border border-white/20 px-5 py-2.5 font-semibold text-white transition-colors hover:bg-white/10"
          >
            Sign in
          </Link>
        </div>
      </section>
    </main>
  );
}

function RootChrome() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { close: closeTitleModal } = useTitleModalActions();
  const { active: titleModal } = useTitleModalState();
  const { resolved: displayMode, navigationStyle } = useDisplayMode();
  const { user } = useAuth();
  const experimentalFeatures = useExperimentalFeatures();
  useSyncAutoLandscapeToNative();
  const LEGAL =
    path === "/privacy" || path === "/terms" || path === "/disclaimer" || path === "/faq";

  const [mounted, setMounted] = useState(false);
  const [hasVisitedHome, setHasVisitedHome] = useState(path === "/" || path === "/profile");
  const focusPathRef = useRef(path);
  const tvModeRef = useRef(displayMode === "tv");
  tvModeRef.current = displayMode === "tv";

  useEffect(() => {
    const rememberFocus = (event: FocusEvent) => {
      if (!tvModeRef.current || !(event.target instanceof HTMLElement)) return;
      if (event.target.closest("[data-tv-sidebar]")) return;
      const identity = tvFocusIdentity(event.target);
      if (identity) tvFocusByPath.set(focusPathRef.current, identity);
    };
    window.addEventListener("focusin", rememberFocus);
    return () => window.removeEventListener("focusin", rememberFocus);
  }, []);

  useEffect(() => {
    const previousPath = focusPathRef.current;
    focusPathRef.current = path;
    if (previousPath === path || displayMode !== "tv") return;
    const identity = tvFocusByPath.get(path);
    if (!identity) return;
    const frame = requestAnimationFrame(() => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((candidate) => {
        if (candidate.hidden || candidate.closest("[inert]")) return false;
        for (
          let element: HTMLElement | null = candidate;
          element;
          element = element.parentElement
        ) {
          const style = window.getComputedStyle(element);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.pointerEvents === "none" ||
            Number(style.opacity) === 0
          ) {
            return false;
          }
        }
        return candidate.getClientRects().length > 0;
      });
      const target = candidates.find((candidate) => tvFocusIdentity(candidate) === identity);
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [displayMode, path]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const onAndroidBack = (event: Event) => {
      if (event.defaultPrevented) return;
      if (titleModal) {
        event.preventDefault();
        closeTitleModal();
        return;
      }

      const isVisible = (element: HTMLElement | null): element is HTMLElement => {
        if (!element) return false;
        const style = window.getComputedStyle(element);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) !== 0 &&
          element.getClientRects().length > 0
        );
      };
      const settings = document.querySelector<HTMLElement>(
        '[role="dialog"][aria-labelledby="settings-title"]',
      );
      const dialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
      ).filter((element) => isVisible(element) && element !== settings);
      const dialog = dialogs
        .sort(
          (a, b) =>
            Number.parseInt(window.getComputedStyle(a).zIndex || "0", 10) -
            Number.parseInt(window.getComputedStyle(b).zIndex || "0", 10),
        )
        .at(-1);
      if (dialog) {
        event.preventDefault();
        const active = document.activeElement;
        const target = active instanceof HTMLElement && dialog.contains(active) ? active : dialog;
        const escape = new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        });
        target.dispatchEvent(escape);
        if (!escape.defaultPrevented) {
          dialog
            .querySelector<HTMLElement>(
              'button[aria-label*="Close" i], button[aria-label*="Cancel" i], a[aria-label*="Close" i]',
            )
            ?.click();
        }
        return;
      }

      const closeSearch = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Close search"]',
      );
      if (isVisible(closeSearch)) {
        event.preventDefault();
        closeSearch.click();
        return;
      }

      const active = document.activeElement;
      const expandedTriggers = Array.from(
        document.querySelectorAll<HTMLElement>('[aria-expanded="true"]'),
      ).filter(isVisible);
      const expanded =
        active instanceof HTMLElement
          ? active.closest<HTMLElement>('[aria-expanded="true"]')
          : null;
      const openMenu = isVisible(expanded) ? expanded : expandedTriggers.at(-1);
      if (openMenu) {
        event.preventDefault();
        openMenu.click();
        return;
      }

      if (isVisible(settings)) return;
    };
    window.addEventListener("watchwave:android-back", onAndroidBack);
    return () => window.removeEventListener("watchwave:android-back", onAndroidBack);
  }, [closeTitleModal, titleModal]);

  useEffect(() => {
    if (path === "/" || path === "/profile") setHasVisitedHome(true);
  }, [path]);

  const decision = useGateDecision(path);

  useEffect(() => {
    const onRemoteBack = (event: KeyboardEvent) => {
      if (displayMode !== "tv") return;
      if (!isTvBackKey(event)) return;

      const active = document.activeElement;
      if (
        event.key === "Backspace" &&
        active instanceof HTMLElement &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)
      ) {
        return;
      }
      const dialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
      ).filter((element) => {
        const style = window.getComputedStyle(element);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          element.getClientRects().length > 0
        );
      });
      const dialog = dialogs
        .sort(
          (a, b) =>
            Number.parseInt(window.getComputedStyle(a).zIndex || "0", 10) -
            Number.parseInt(window.getComputedStyle(b).zIndex || "0", 10),
        )
        .at(-1);
      const expanded = active?.closest('[aria-expanded="true"]');
      if (dialog || expanded) {
        const closeButton = dialog?.querySelector<HTMLElement>(
          'button[aria-label*="Close" i], button[aria-label*="Cancel" i]',
        );
        if (closeButton) closeButton.click();
        else if (expanded instanceof HTMLElement) expanded.click();
        else if (event.key !== "Escape") {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        }
        event.preventDefault();
        return;
      }

      event.preventDefault();
      // Already in the sidebar: nothing to do. Top-level pages: Back opens the sidebar.
      if (active instanceof HTMLElement && active.closest("[data-tv-sidebar]")) return;
      if (isTvTopLevel(path)) {
        focusTvSidebar();
        return;
      }
      const state = window.history.state as { __TSR_index?: unknown } | null;
      if (typeof state?.__TSR_index === "number" && state.__TSR_index > 0) {
        window.history.back();
      } else {
        void navigate({ to: "/", replace: true });
      }
    };
    window.addEventListener("keydown", onRemoteBack);
    return () => window.removeEventListener("keydown", onRemoteBack);
  }, [displayMode, navigate, path]);

  const bare =
    decision === "auth" ||
    decision === "auth-error" ||
    decision === "to-auth" ||
    decision === "wait" ||
    decision === "home-skeleton" ||
    path === "/profiles" ||
    path === "/auth" ||
    path.startsWith("/signup/") ||
    path === "/onboarding" ||
    path === "/reset-password" ||
    (LEGAL && mounted && !user);
  const christmasModeEnabled = experimentalFeatures.enabled && experimentalFeatures.christmasMode;
  return (
    <>
      <TopProgressBar />
      {christmasModeEnabled && (
        <>
          {decision === "allow" && !path.startsWith("/title/") && <ChristmasBackground />}
          <div className="christmas-snow-layer" aria-hidden="true">
            <ChristmasSnow />
          </div>
        </>
      )}
      <ProfileGate />
      <HydrateFailureWatcher />
      <Suspense fallback={null}>
        <SignInPrompt />
      </Suspense>
      {(decision === "home-skeleton" || decision === "wait") && <ProfilePickerSkeleton />}
      {decision === "allow" && !bare && (
        <Suspense fallback={null}>
          <LazyDiscordInviteModal />
        </Suspense>
      )}
      {decision === "auth" && (
        <main data-mobile-safe-page="" className="min-h-screen">
          <Suspense fallback={null}>
            <LazyAuthPage />
          </Suspense>
        </main>
      )}
      {decision === "auth-error" && <AuthStartupError />}

      {decision === "allow" && (
        <>
          {!bare && (displayMode === "tv" ? <TvSidebar /> : <Navbar />)}
          <main
            data-tv-content=""
            data-mobile-safe-page={
              displayMode !== "tv" && path !== "/profile" && !path.startsWith("/title/")
                ? ""
                : undefined
            }
            className={`min-h-screen pb-[104px] ${path === "/profile" ? "relative z-[150]" : ""} ${
              christmasModeEnabled ? "christmas-card-snow-enabled" : ""
            } ${christmasModeEnabled ? "christmas-page-background" : ""} ${
              navigationStyle === "dock" ? "lg:pb-[104px]" : "lg:pb-0"
            }`}
          >
            {hasVisitedHome && mounted && (
              <ContinuousAmbientScope active={path === "/" || path === "/profile"}>
                <div
                  className={path === "/" || path === "/profile" ? "" : "hidden"}
                  aria-hidden={path !== "/" && path !== "/profile"}
                  inert={path !== "/" && path !== "/profile"}
                >
                  <Suspense fallback={null}>
                    <LazyHomeBackground />
                  </Suspense>
                </div>
              </ContinuousAmbientScope>
            )}
            {path !== "/" && <Outlet />}
          </main>
          {!bare && <Footer />}
          {!bare && <ContextActions />}
        </>
      )}

      {(decision === "to-auth" || decision === "to-onboarding") && (
        <div className="fixed inset-0 z-[500] bg-[var(--nf-bg)]" aria-hidden="true" />
      )}

      <Toaster theme="dark" position="bottom-right" richColors closeButton />
      <VercelAnalytics />
    </>
  );
}

function RootComponent() {
  return (
    <AuthProvider>
      <ContinuousAmbient>
        <DisplayModeProvider>
          <CardStyleProvider>
            <TitleModalProvider>
              <RootChrome />
              <TitleModalMount />
            </TitleModalProvider>
          </CardStyleProvider>
        </DisplayModeProvider>
      </ContinuousAmbient>
    </AuthProvider>
  );
}
