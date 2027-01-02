import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  Copy,
  Download,
  FlaskConical,
  GripVertical,
  Headphones,
  KeyRound,
  LayoutGrid,
  Info,
  LockKeyhole,
  Link2,
  Paintbrush,
  Play,
  Search,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { storage } from "@/lib/storage";
import {
  applyImport,
  buildExport,
  exportFilename,
  parseExportFile,
  type ImportMode,
  type WatchWaveExport,
} from "@/lib/dataTransfer";
import { clearAllWatchStatuses, clearAllWatchlistFlags } from "@/lib/titleState";
import { useDisplayMode, type Mode } from "@/lib/displayMode";
import { useAuth } from "@/lib/authContext";
import { friendlyError } from "@/lib/errors";
import { notify } from "@/lib/notify";
import { useCardStyle, type CardStyle } from "@/lib/cardStyle";
import { clearSearchHistory } from "@/lib/searchHistory";
import { updateExperimentalFeatures, useExperimentalFeatures } from "@/lib/experimentalFeatures";
import { resetMatchScore } from "@/lib/recommendationEngine";
import { HistoryCards } from "@/components/HistoryCards";
import {
  getHomeRowDefinitions,
  resetHomeRowPreferences,
  updateHomeRowPreferences,
  useHomeRowPreferences,
  type HomeRowId,
} from "@/lib/homeRowPreferences";
import { profileDb, setProfilePin, useActiveProfile } from "@/lib/profileDb";
import { animateThumbsAvatarUrl } from "@/lib/profileAvatarOptions";
import {
  DEFAULT_PLAYER_PREFERENCES,
  isAndroidApp,
  isNativeApp,
  usePlayerPreferences,
  VIDRIFT_HIDDEN_CONTROLS,
} from "@/lib/playerPreferences";
import { removeItemSafe } from "@/lib/safeStorage";
import {
  disconnectTraktAccount,
  getTraktIntegration,
  startTraktAuthorization,
  syncTraktAccount,
  updateTraktPreferences,
} from "@/lib/trakt.functions";
import { applyTraktSync } from "@/lib/traktSync";
import {
  cancelSimklAuthorization,
  disconnectSimklAccount,
  getSimklIntegration,
  pollSimklPin,
  startSimklPin as requestSimklPin,
  syncSimklAccount,
  updateSimklPreferences,
} from "@/lib/simkl.functions";
import { applySimklSync } from "@/lib/simklSync";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Settings — WatchWave" },
      { name: "description", content: "Manage your WatchWave settings on WatchWave." },
      { property: "og:title", content: "Settings — WatchWave" },
      { property: "og:description", content: "Manage your WatchWave settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProfilePage,
});

/* ------------------------------------------------------------------ */
/*  Shared building blocks (one look for every row, toggle and button) */
/* ------------------------------------------------------------------ */

const SETTINGS_FONT = '"Inter Variable", system-ui, sans-serif';

type BtnVariant = "default" | "danger" | "solid";
const MATTE_CONTROL_STYLE = {
  background: "#303030",
};

/**
 * Fixed-size switch. The width/height are locked (and flex-none) so it can never
 * get squished into an oval when it sits inside a flex row.
 */
function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative box-border inline-block flex-none shrink-0 rounded-full border-0 p-0 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-40"
      style={{
        position: "relative",
        display: "block",
        boxSizing: "border-box",
        width: 46,
        minWidth: 46,
        maxWidth: 46,
        height: 26,
        minHeight: 26,
        maxHeight: 26,
        flex: "0 0 46px",
        padding: 0,
        border: 0,
        appearance: "none",
        WebkitAppearance: "none",
        lineHeight: 0,
        background: checked ? "#ececec" : "#3a3a3a",
      }}
    >
      <span
        aria-hidden="true"
        className="absolute block rounded-full transition-[left,background-color] duration-200"
        style={{
          left: checked ? 23 : 3,
          top: 3,
          width: 20,
          height: 20,
          background: checked ? "#171717" : "#ffffff",
        }}
      />
    </button>
  );
}

function Btn({
  variant = "default",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  const styles: Record<BtnVariant, string> = {
    default: "bg-transparent text-white hover:brightness-110 disabled:opacity-50",
    danger: "bg-[#3b1f1f] text-[#f0766a] hover:bg-[#4a2625] disabled:opacity-50",
    solid:
      "bg-[#ececec] text-[#111] hover:bg-white disabled:bg-[#8a8a8a] disabled:text-[#111] disabled:opacity-100",
  };
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold tracking-normal transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed ${styles[variant]} ${className}`}
      style={variant === "default" ? MATTE_CONTROL_STYLE : undefined}
    />
  );
}

function IconBtn({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[10px] bg-transparent text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-30 ${className}`}
      style={MATTE_CONTROL_STYLE}
    />
  );
}

function Section({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className ?? "mt-7 first:mt-0 md:mt-10"}>
      {title && <h2 className="text-xl font-bold tracking-tight text-white">{title}</h2>}
      {description && (
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#9b9b9b]">{description}</p>
      )}
      <div className="mt-2">{children}</div>
    </section>
  );
}

/**
 * One settings row. Never wraps by default (label left, control right) so there are
 * no odd gaps on phones. Use `stack` for wide controls (segmented buttons) – they
 * drop under the label on mobile and sit on the right on larger screens.
 */
function Row({
  label,
  description,
  danger = false,
  stack = false,
  children,
}: {
  label: string;
  description?: ReactNode;
  danger?: boolean;
  stack?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={`flex min-h-[44px] gap-x-3 gap-y-2 border-b border-[#2c2c2c] py-2 last:border-b-0 md:min-h-[40px] md:py-1 ${
        stack ? "flex-col items-stretch sm:flex-row sm:items-center" : "items-center"
      }`}
    >
      <div className="min-w-0 flex-1">
        <div
          className={`text-base font-bold leading-5 ${danger ? "text-[#f0766a]" : "text-white"}`}
        >
          {label}
        </div>
        {description && <p className="mt-0.5 text-sm leading-5 text-[#9b9b9b]">{description}</p>}
      </div>
      {children !== undefined && (
        <div
          className={`flex items-center gap-2 ${stack ? "min-w-0 max-w-full sm:shrink-0" : "shrink-0"}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

const fieldClass =
  "h-10 w-full rounded-xl border border-white/10 bg-[#202020] px-4 text-sm font-semibold text-white placeholder-[#9b9b9b] outline-none transition hover:bg-[#242424] focus-visible:ring-2 focus-visible:ring-white/70";

function Spinner() {
  return (
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/60 border-t-transparent" />
  );
}

/* ------------------------------------------------------------------ */
/*  Appearance                                                         */
/* ------------------------------------------------------------------ */

const LAYOUTS: { id: Mode; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "Match this device" },
  { id: "tv", label: "TV", hint: "Big screen, 10-foot" },
  { id: "desktop", label: "Desktop", hint: "Mouse & keyboard" },
  { id: "tablet", label: "Tablet", hint: "Touch, medium" },
  { id: "mobile", label: "Mobile", hint: "Compact, one hand" },
];

const CARD_STYLES: { id: CardStyle; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "Vertical on phones, horizontal on larger screens" },
  { id: "horizontal", label: "Horizontal", hint: "The original landscape layout" },
  { id: "vertical", label: "Vertical", hint: "Poster-style artwork with side hover" },
];

function ChoiceButtons<T extends string>({
  value,
  options,
  label,
  onChange,
}: {
  value: T;
  options: { id: T; label: string; hint?: string }[];
  label: string;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full bg-[#242424] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.id)}
            title={option.hint}
            className={`min-h-8 shrink-0 rounded-full px-3.5 py-1.5 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              selected
                ? "bg-[#ededed] text-[#171717]"
                : "text-white/75 hover:bg-white/[0.08] hover:text-white"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const PLAYER_QUALITIES = ["Auto", "4K", "1080p", "720p", "480p"] as const;

function AppearancePanel() {
  const { mode, resolved, setMode, navigationStyle, setNavigationStyle } = useDisplayMode();
  const { preference, setCardStyle } = useCardStyle();
  const layoutHint = LAYOUTS.find((l) => l.id === mode)?.hint;
  const cardHint = CARD_STYLES.find((c) => c.id === preference)?.hint;

  return (
    <Section title="Display" description="Changes apply instantly on this device.">
      <Row
        stack
        label="Screen layout"
        description={
          <>
            {layoutHint}. Currently showing the{" "}
            <span className="capitalize text-white/80">{resolved}</span> layout.
          </>
        }
      >
        <ChoiceButtons label="Screen layout" value={mode} onChange={setMode} options={LAYOUTS} />
      </Row>
      <Row stack label="Card style" description={cardHint}>
        <ChoiceButtons
          label="Card style"
          value={preference}
          onChange={setCardStyle}
          options={CARD_STYLES}
        />
      </Row>
      <Row
        stack
        label="Navigation style"
        description="Use the standard top tabs or show the navigation dock on any screen size."
      >
        <ChoiceButtons
          label="Navigation style"
          value={navigationStyle}
          onChange={setNavigationStyle}
          options={[
            { id: "normal", label: "Normal", hint: "Keep navigation in its usual position" },
            { id: "dock", label: "Dock", hint: "Hide top tabs and use the bottom dock" },
          ]}
        />
      </Row>
    </Section>
  );
}

function PlayerPanel() {
  const { preferences, updatePreferences } = usePlayerPreferences();
  const isAppMode = isAndroidApp();

  const update = (patch: Partial<typeof preferences>) => {
    try {
      updatePreferences(patch);
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't save player settings."));
    }
  };

  return (
    <Section
      title="Playback"
      description="These preferences apply to the active profile and the next playback session."
    >
      <Row stack label="Preferred quality">
        <ChoiceButtons
          label="Preferred video quality"
          value={preferences.quality}
          options={PLAYER_QUALITIES.map((quality) => ({
            id: quality,
            label: quality,
          }))}
          onChange={(quality) => update({ quality })}
        />
      </Row>
      <Row label="Autoplay">
        <Toggle
          label="Autoplay"
          checked={preferences.autoplay}
          onChange={(checked) => update({ autoplay: checked })}
        />
      </Row>
      <Row label="Start muted">
        <Toggle
          label="Start muted"
          checked={preferences.muted}
          onChange={(checked) => update({ muted: checked })}
        />
      </Row>
      <Row
        label="Show next up info"
        description="Use the next episode card and button instead of the episode list."
      >
        <Toggle
          label="Show next up info"
          checked={preferences.showNextUpInfo}
          onChange={(checked) => update({ showNextUpInfo: checked })}
        />
      </Row>
      {isAppMode && (
        <Row
          label="Auto landscape on play"
          description="Rotate to landscape automatically when a video starts. Off lets your device's own rotation lock decide."
        >
          <Toggle
            label="Auto landscape on play"
            checked={preferences.autoLandscapeOnPlay}
            onChange={(checked) => update({ autoLandscapeOnPlay: checked })}
          />
        </Row>
      )}
      {isNativeApp() && (
        <Row
          label="Data saver"
          description="Uses smaller posters, turns off trailer previews and keeps video at 720p or lower. Applies to new loads."
        >
          <Toggle
            label="Data saver"
            checked={preferences.dataSaver}
            onChange={(checked) => update({ dataSaver: checked })}
          />
        </Row>
      )}
      <Row label="Hide controls" description="Turn on a control to hide it during playback." />
      {VIDRIFT_HIDDEN_CONTROLS.map((control) => {
        const hidden = preferences.hiddenControls.includes(control);
        const label =
          control === "pausecard"
            ? "Pause card"
            : control === "pip"
              ? "Picture-in-picture"
              : `${control[0].toUpperCase()}${control.slice(1)}`;
        return (
          <Row key={control} label={label}>
            <Toggle
              label={`Hide ${label}`}
              checked={hidden}
              onChange={(checked) => {
                const hiddenControls = checked
                  ? [...preferences.hiddenControls, control]
                  : preferences.hiddenControls.filter((item) => item !== control);
                update({ hiddenControls });
              }}
            />
          </Row>
        );
      })}
    </Section>
  );
}

function IntegrationsPanel() {
  const { user } = useAuth();
  const connected = !!user && !user.isGuest;
  const [trakt, setTrakt] = useState<{
    status: "disconnected" | "connected" | "reconnect";
    username?: string | null;
    preferences?: {
      scrobblePlays: boolean;
      importWatchHistory: boolean;
      syncWatchlist: boolean;
    };
  } | null>(null);
  const [loadingTrakt, setLoadingTrakt] = useState(true);
  const [traktError, setTraktError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [savingPreference, setSavingPreference] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [simkl, setSimkl] = useState<{
    status: "disconnected" | "connected" | "reconnect";
    preferences?: {
      scrobblePlays: boolean;
      importWatchHistory: boolean;
      syncWatchlist: boolean;
    };
  } | null>(null);
  const [loadingSimkl, setLoadingSimkl] = useState(true);
  const [simklError, setSimklError] = useState("");
  const [simklPin, setSimklPin] = useState<{
    userCode: string;
    verificationUrl: string;
    expiresAt: string;
    interval: number;
  } | null>(null);
  const [simklPinExpired, setSimklPinExpired] = useState(false);
  const [simklNow, setSimklNow] = useState(Date.now());
  const [simklPinError, setSimklPinError] = useState("");
  const [connectingSimkl, setConnectingSimkl] = useState(false);
  const [savingSimklPreference, setSavingSimklPreference] = useState(false);
  const [disconnectingSimkl, setDisconnectingSimkl] = useState(false);
  const [confirmDisconnectSimkl, setConfirmDisconnectSimkl] = useState(false);
  const [syncingSimkl, setSyncingSimkl] = useState(false);

  useEffect(() => {
    if (!connected) {
      setTrakt({ status: "disconnected" });
      setLoadingTrakt(false);
      return;
    }
    let active = true;
    setLoadingTrakt(true);
    void getTraktIntegration()
      .then((result) => {
        if (active) {
          setTrakt(result);
          setTraktError("");
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error && error.message.startsWith("Trakt database setup is incomplete.")
            ? error.message
            : friendlyError(error, "Couldn't load Trakt settings.");
        setTraktError(message);
      })
      .finally(() => {
        if (active) setLoadingTrakt(false);
      });
    return () => {
      active = false;
    };
  }, [connected]);

  useEffect(() => {
    if (!connected) {
      setSimkl({ status: "disconnected" });
      setLoadingSimkl(false);
      return;
    }
    let active = true;
    setLoadingSimkl(true);
    void getSimklIntegration()
      .then((result) => {
        if (active) {
          setSimkl(result);
          setSimklError("");
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error && error.message.startsWith("Simkl database setup is incomplete.")
            ? error.message
            : friendlyError(error, "Couldn't load Simkl settings.");
        setSimklError(message);
      })
      .finally(() => {
        if (active) setLoadingSimkl(false);
      });
    return () => {
      active = false;
    };
  }, [connected]);

  useEffect(() => {
    if (!simklPin || simklPinExpired || simkl?.status === "connected") return;
    let active = true;
    let timer: number | undefined;
    const minimumInterval = Math.max(1, simklPin.interval) * 1000;
    const poll = async () => {
      if (!active) return;
      if (Date.parse(simklPin.expiresAt) <= Date.now()) {
        setSimklPinExpired(true);
        void cancelSimklAuthorization().catch((error: unknown) => {
          console.error("[simkl] Couldn't remove expired PIN", error);
        });
        return;
      }
      try {
        const result = await pollSimklPin({ data: { userCode: simklPin.userCode } });
        if (!active) return;
        if (result.status === "connected") {
          setSimklPin(null);
          setSimklPinExpired(false);
          setSimklPinError("");
          const status = await getSimklIntegration();
          if (active) {
            setSimkl(status);
            setSimklError("");
          }
          notify.success("Simkl connected.");
          return;
        }
        if (result.status === "expired") {
          setSimklPinExpired(true);
          return;
        }
        if (result.status === "invalid" || result.status === "error") {
          setSimklPinError(
            result.status === "error" ? result.message : "This Simkl code is no longer valid.",
          );
          return;
        }
        const nextInterval =
          result.status === "pending" || result.status === "slow_down"
            ? Math.max(minimumInterval, result.interval * 1000)
            : minimumInterval;
        timer = window.setTimeout(poll, nextInterval);
      } catch (error) {
        if (!active) return;
        setSimklPinError(friendlyError(error, "Couldn't check Simkl authorization."));
        timer = window.setTimeout(poll, minimumInterval);
      }
    };
    timer = window.setTimeout(poll, minimumInterval);
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [simklPin, simklPinExpired, simkl?.status]);

  useEffect(() => {
    if (!simklPin || simklPinExpired) return;
    const timer = window.setInterval(() => setSimklNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [simklPin, simklPinExpired]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("trakt");
    if (result !== "connected" && result !== "error") return;
    url.searchParams.delete("trakt");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    if (result === "connected") notify.success("Trakt connected.");
    else notify.error("Trakt authorization failed or was cancelled. Please try again.");
  }, []);

  const beginTraktConnection = async () => {
    setConnecting(true);
    try {
      const { authorizationUrl } = await startTraktAuthorization();
      window.location.assign(authorizationUrl);
    } catch (error) {
      const message =
        error instanceof Error && error.message.startsWith("Trakt database setup is incomplete.")
          ? error.message
          : friendlyError(error, "Couldn't start Trakt authorization.");
      notify.error(message);
      setConnecting(false);
    }
  };

  const saveTraktPreference = async (
    preference: "scrobblePlays" | "importWatchHistory" | "syncWatchlist",
    value: boolean,
  ) => {
    setSavingPreference(true);
    const data =
      preference === "scrobblePlays"
        ? { scrobblePlays: value }
        : preference === "importWatchHistory"
          ? { importWatchHistory: value }
          : { syncWatchlist: value };
    try {
      await updateTraktPreferences({ data });
      setTrakt((current) =>
        current?.preferences
          ? { ...current, preferences: { ...current.preferences, [preference]: value } }
          : current,
      );
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't save Trakt settings."));
    } finally {
      setSavingPreference(false);
    }
  };

  const runTraktSync = async () => {
    setSyncing(true);
    try {
      const result = await syncTraktAccount({ data: { force: false } });
      await applyTraktSync(result.data);
      notify.success(result.changed ? "Trakt sync complete." : "Your Trakt history is up to date.");
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't sync with Trakt."));
    } finally {
      setSyncing(false);
    }
  };

  const removeTraktConnection = async () => {
    setDisconnecting(true);
    try {
      const result = await disconnectTraktAccount();
      setTrakt({ status: "disconnected" });
      setConfirmDisconnect(false);
      notify.success(
        result.revoked
          ? "Trakt disconnected."
          : "Trakt disconnected here. Its authorization could not be revoked remotely.",
      );
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't disconnect Trakt."));
    } finally {
      setDisconnecting(false);
    }
  };

  const beginSimklConnection = async () => {
    setConnectingSimkl(true);
    setSimklPinError("");
    setSimklError("");
    try {
      const pin = await requestSimklPin();
      setSimklPin(pin);
      setSimklNow(Date.now());
      setSimklPinExpired(false);
      setSimkl({ status: "disconnected" });
    } catch (error) {
      const message =
        error instanceof Error && error.message.startsWith("Simkl database setup is incomplete.")
          ? error.message
          : friendlyError(error, "Couldn't start Simkl authorization.");
      setSimklError(message);
      notify.error(message);
    } finally {
      setConnectingSimkl(false);
    }
  };

  const closeSimklPin = async () => {
    setSimklPin(null);
    setSimklPinExpired(false);
    setSimklPinError("");
    try {
      await cancelSimklAuthorization();
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't cancel Simkl authorization."));
    }
  };

  const copySimklCode = async () => {
    if (!simklPin) return;
    try {
      await navigator.clipboard.writeText(simklPin.userCode);
      notify.success("Simkl code copied.");
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't copy the Simkl code."));
    }
  };

  const saveSimklPreference = async (
    preference: "scrobblePlays" | "importWatchHistory" | "syncWatchlist",
    value: boolean,
  ) => {
    setSavingSimklPreference(true);
    const data =
      preference === "scrobblePlays"
        ? { scrobblePlays: value }
        : preference === "importWatchHistory"
          ? { importWatchHistory: value }
          : { syncWatchlist: value };
    try {
      await updateSimklPreferences({ data });
      setSimkl((current) =>
        current?.preferences
          ? { ...current, preferences: { ...current.preferences, [preference]: value } }
          : current,
      );
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't save Simkl settings."));
    } finally {
      setSavingSimklPreference(false);
    }
  };

  const runSimklSync = async () => {
    if (!simkl?.preferences) return;
    setSyncingSimkl(true);
    try {
      const result = await syncSimklAccount();
      await applySimklSync(result.data, simkl.preferences);
      notify.success(result.changed ? "Simkl sync complete." : "Your Simkl history is up to date.");
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't sync with Simkl."));
    } finally {
      setSyncingSimkl(false);
    }
  };

  const removeSimklConnection = async () => {
    setDisconnectingSimkl(true);
    try {
      await disconnectSimklAccount();
      setSimkl({ status: "disconnected" });
      setConfirmDisconnectSimkl(false);
      setSimklPin(null);
      setSimklPinExpired(false);
      notify.success("Simkl disconnected.");
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't disconnect Simkl."));
    } finally {
      setDisconnectingSimkl(false);
    }
  };

  return (
    <Section title="Tracking">
      <div className="flex flex-col">
        <div className="order-3">
          <Row label="WatchWave cloud sync">
            <span className="text-sm font-bold text-[#9b9b9b]">
              {connected ? "Connected" : "Not connected"}
            </span>
          </Row>
        </div>
        <div className="order-2 border-b border-[#2c2c2c]">
          <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
            <h3 className="text-base font-bold text-white">Trakt</h3>
            {trakt?.status === "connected" ? (
              confirmDisconnect ? (
                <div className="flex items-center gap-2">
                  <Btn
                    variant="danger"
                    disabled={disconnecting}
                    onClick={() => void removeTraktConnection()}
                  >
                    {disconnecting ? "Disconnecting…" : "Confirm"}
                  </Btn>
                  <Btn disabled={disconnecting} onClick={() => setConfirmDisconnect(false)}>
                    Cancel
                  </Btn>
                </div>
              ) : (
                <Btn variant="danger" onClick={() => setConfirmDisconnect(true)}>
                  Disconnect
                </Btn>
              )
            ) : (
              <Btn
                disabled={!connected || loadingTrakt || connecting}
                onClick={() => void beginTraktConnection()}
                className="min-w-[104px]"
              >
                {connecting
                  ? "Connecting…"
                  : trakt?.status === "reconnect"
                    ? "Reconnect"
                    : "Connect"}
              </Btn>
            )}
          </div>

          {traktError && <p className="pb-2 text-sm font-semibold text-[#f0766a]">{traktError}</p>}
          {trakt?.status === "connected" && trakt.preferences && (
            <div className="pb-3">
              <Row label="Scrobble my plays">
                <Toggle
                  label="Scrobble my plays"
                  checked={trakt.preferences.scrobblePlays}
                  disabled={savingPreference}
                  onChange={(value) => void saveTraktPreference("scrobblePlays", value)}
                />
              </Row>
              <Row label="Import my watch history">
                <Toggle
                  label="Import my watch history"
                  checked={trakt.preferences.importWatchHistory}
                  disabled={savingPreference}
                  onChange={(value) => void saveTraktPreference("importWatchHistory", value)}
                />
              </Row>
              <Row label="Sync watchlist">
                <Toggle
                  label="Sync watchlist"
                  checked={trakt.preferences.syncWatchlist}
                  disabled={savingPreference}
                  onChange={(value) => void saveTraktPreference("syncWatchlist", value)}
                />
              </Row>
              <div className="mt-3 flex justify-end">
                <Btn disabled={syncing} onClick={() => void runTraktSync()}>
                  {syncing ? "Syncing…" : "Sync now"}
                </Btn>
              </div>
            </div>
          )}
        </div>
        <div className="order-1 border-b border-[#2c2c2c]">
          <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
            <h3 className="text-base font-bold text-white">Simkl</h3>
            {simkl?.status === "connected" ? (
              confirmDisconnectSimkl ? (
                <div className="flex items-center gap-2">
                  <Btn
                    variant="danger"
                    disabled={disconnectingSimkl}
                    onClick={() => void removeSimklConnection()}
                  >
                    {disconnectingSimkl ? "Disconnecting…" : "Confirm"}
                  </Btn>
                  <Btn
                    disabled={disconnectingSimkl}
                    onClick={() => setConfirmDisconnectSimkl(false)}
                  >
                    Cancel
                  </Btn>
                </div>
              ) : (
                <Btn variant="danger" onClick={() => setConfirmDisconnectSimkl(true)}>
                  Disconnect
                </Btn>
              )
            ) : !simklPin ? (
              <Btn
                disabled={!connected || loadingSimkl || connectingSimkl}
                onClick={() => void beginSimklConnection()}
                className="min-w-[104px]"
              >
                {connectingSimkl
                  ? "Connecting…"
                  : simkl?.status === "reconnect"
                    ? "Reconnect"
                    : "Connect"}
              </Btn>
            ) : null}
          </div>

          {simklError && <p className="pb-2 text-sm font-semibold text-[#f0766a]">{simklError}</p>}
          {simklPin && (
            <div className="mb-3 rounded-lg border border-white/10 bg-white/[0.03] p-4">
              {simklPinExpired ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-[#bdbdbd]">
                    This Simkl code expired. Get a new code to continue.
                  </p>
                  <div className="flex gap-2">
                    <Btn disabled={connectingSimkl} onClick={() => void beginSimklConnection()}>
                      {connectingSimkl ? "Getting code…" : "Get a new code"}
                    </Btn>
                    <Btn onClick={() => void closeSimklPin()}>Close</Btn>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-[#bdbdbd]">
                        Go to{" "}
                        <a
                          href={simklPin.verificationUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-white underline underline-offset-2"
                        >
                          simkl.com/pin
                        </a>{" "}
                        and enter this code:
                      </p>
                      <p className="mt-2 font-mono text-3xl font-bold tracking-[0.2em] text-white">
                        {simklPin.userCode}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Btn onClick={() => void copySimklCode()}>
                        <Copy className="h-4 w-4" />
                        Copy
                      </Btn>
                      <Btn onClick={() => void closeSimklPin()}>Close</Btn>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#9b9b9b]">
                    Expires in{" "}
                    {Math.max(0, Math.ceil((Date.parse(simklPin.expiresAt) - simklNow) / 1000))}{" "}
                    seconds. Waiting for Simkl authorization…
                  </p>
                  {simklPinError && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#f0766a]">{simklPinError}</p>
                      <Btn disabled={connectingSimkl} onClick={() => void beginSimklConnection()}>
                        {connectingSimkl ? "Getting code…" : "Get a new code"}
                      </Btn>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {simkl?.status === "connected" && simkl.preferences && (
            <div className="pb-3">
              <Row label="Scrobble my plays">
                <Toggle
                  label="Scrobble my plays"
                  checked={simkl.preferences.scrobblePlays}
                  disabled={savingSimklPreference}
                  onChange={(value) => void saveSimklPreference("scrobblePlays", value)}
                />
              </Row>
              <Row label="Import my watch history">
                <Toggle
                  label="Import my watch history"
                  checked={simkl.preferences.importWatchHistory}
                  disabled={savingSimklPreference}
                  onChange={(value) => void saveSimklPreference("importWatchHistory", value)}
                />
              </Row>
              <Row label="Sync watchlist">
                <Toggle
                  label="Sync watchlist"
                  checked={simkl.preferences.syncWatchlist}
                  disabled={savingSimklPreference}
                  onChange={(value) => void saveSimklPreference("syncWatchlist", value)}
                />
              </Row>
              <div className="mt-3 flex justify-end">
                <Btn disabled={syncingSimkl} onClick={() => void runSimklSync()}>
                  {syncingSimkl ? "Syncing…" : "Sync now"}
                </Btn>
              </div>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

function AboutPanel() {
  return (
    <>
      <Section title="About" description="About WatchWave and the policies that govern your use.">
        <Row label="App name">
          <span className="text-sm font-bold text-white">WatchWave</span>
        </Row>
        <Row label="Terms of use">
          <Link
            to="/terms"
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-[#2d2d2d] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#3a3a3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            View
          </Link>
        </Row>
        <Row label="Privacy policy">
          <Link
            to="/privacy"
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-[#2d2d2d] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#3a3a3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            View
          </Link>
        </Row>
      </Section>
      <Section
        title="Keyboard shortcuts"
        description="Global shortcuts work outside text fields and dialogs. Player shortcuts depend on the active provider."
      >
        <Row label="Open search">
          <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1 text-xs font-bold text-white/80">
            /
          </kbd>
        </Row>
        <Row label="Choose a search suggestion">
          <span className="flex items-center gap-2 text-xs font-semibold text-white/65">
            <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1">↑</kbd>
            <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1">↓</kbd>
            <span>then</span>
            <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1">Enter</kbd>
          </span>
        </Row>
        <Row label="Navigate in TV mode">
          <span className="flex items-center gap-2 text-xs font-semibold text-white/65">
            <span>Arrow keys</span>
            <span>·</span>
            <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1">Enter</kbd>
          </span>
        </Row>
        <Row label="Go back">
          <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1 text-xs font-bold text-white/80">
            Backspace
          </kbd>
        </Row>
        <Row label="Player fullscreen / mute">
          <span className="flex items-center gap-2 text-xs font-semibold text-white/65">
            <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1">F</kbd>
            <span>/</span>
            <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1">M</kbd>
          </span>
        </Row>
        <Row label="Close the player, dialog, or Settings">
          <kbd className="rounded border border-white/15 bg-white/[0.06] px-2 py-1 text-xs font-bold text-white/80">
            Esc
          </kbd>
        </Row>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Content                                                            */
/* ------------------------------------------------------------------ */

const isPinned = (id: HomeRowId) => {
  const row = getHomeRowDefinitions().find((item) => item.id === id);
  return !!row && "pinned" in row && !!row.pinned;
};

function HomeRowsSettings() {
  const preferences = useHomeRowPreferences();
  const rows = getHomeRowDefinitions();
  const [dragId, setDragId] = useState<HomeRowId | null>(null);
  const [overId, setOverId] = useState<HomeRowId | null>(null);

  const save = (next: typeof preferences) => {
    if (!updateHomeRowPreferences(next)) {
      notify.error("Couldn't save home row settings.");
    }
  };

  const moveRow = (id: HomeRowId, direction: -1 | 1) => {
    const index = preferences.order.indexOf(id);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= preferences.order.length) return;
    if (isPinned(preferences.order[targetIndex])) return;
    const order = [...preferences.order];
    [order[index], order[targetIndex]] = [order[targetIndex], order[index]];
    save({ ...preferences, order });
  };

  const toggleRow = (id: HomeRowId) => {
    if (isPinned(id)) return;
    const hidden = preferences.hidden.includes(id)
      ? preferences.hidden.filter((rowId) => rowId !== id)
      : [...preferences.hidden, id];
    save({ ...preferences, hidden });
  };

  const dropOn = (targetId: HomeRowId) => {
    const from = dragId ? preferences.order.indexOf(dragId) : -1;
    const to = preferences.order.indexOf(targetId);
    setDragId(null);
    setOverId(null);
    if (from < 0 || to < 0 || from === to || isPinned(targetId)) return;
    const order = [...preferences.order];
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    save({ ...preferences, order });
  };

  return (
    <Section className="mt-4 md:mt-5" title="Home rows">
      {preferences.order.map((id, index) => {
        const row = rows.find((item) => item.id === id);
        if (!row) return null;
        const pinned = isPinned(id);
        const enabled = pinned || !preferences.hidden.includes(id);
        const dragging = dragId === id;
        const hovered = overId === id && dragId !== id && !pinned;

        return (
          <div
            key={id}
            draggable={!pinned}
            onDragStart={(e) => {
              if (pinned) return;
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", id);
              setDragId(id);
            }}
            onDragOver={(e) => {
              if (!dragId || pinned) return;
              e.preventDefault();
              if (overId !== id) setOverId(id);
            }}
            onDrop={(e) => {
              e.preventDefault();
              dropOn(id);
            }}
            onDragEnd={() => {
              setDragId(null);
              setOverId(null);
            }}
            className={`flex min-h-[56px] items-center gap-1 border-b border-[#2c2c2c] py-2 last:border-b-0 ${
              dragging ? "opacity-40" : ""
            } ${hovered ? "bg-white/[0.04]" : ""}`}
          >
            {!pinned && (
              <span
                aria-hidden="true"
                title="Drag to reorder"
                className="grid h-[30px] w-[30px] shrink-0 cursor-grab place-items-center rounded-[10px] bg-[#2d2d2d] text-white active:cursor-grabbing"
              >
                <GripVertical size={16} />
              </span>
            )}
            <IconBtn
              aria-label={`Move ${row.label} up`}
              title="Move up"
              disabled={pinned || index === 0 || isPinned(preferences.order[index - 1])}
              onClick={() => moveRow(id, -1)}
            >
              <ArrowUp size={16} />
            </IconBtn>
            <IconBtn
              aria-label={`Move ${row.label} down`}
              title="Move down"
              disabled={pinned || index === preferences.order.length - 1}
              onClick={() => moveRow(id, 1)}
            >
              <ArrowDown size={16} />
            </IconBtn>

            <div className="ml-2 flex min-w-0 flex-1 items-baseline gap-2">
              <span className="truncate text-[15px] font-bold text-white">{row.label}</span>
              {pinned && (
                <span className="hidden shrink-0 text-xs font-semibold text-white/45 sm:inline">
                  Pinned to top
                </span>
              )}
            </div>

            <Toggle
              checked={enabled}
              onChange={() => toggleRow(id)}
              disabled={pinned}
              label={
                pinned
                  ? `${row.label} is always shown`
                  : `${enabled ? "Hide" : "Show"} ${row.label}`
              }
            />
          </div>
        );
      })}
    </Section>
  );
}

type DataClearAction = "search" | "continue" | "list" | "statuses";

const DATA_CLEAR_ACTIONS: { id: DataClearAction; title: string; description: string }[] = [
  {
    id: "search",
    title: "Clear search history",
    description: "Recent searches saved on this device only.",
  },
  {
    id: "continue",
    title: "Clear Continue Watching",
    description: "Removes all entries and saved playback progress.",
  },
  {
    id: "list",
    title: "Clear My List",
    description: "Removes every title without changing likes or watch statuses.",
  },
  {
    id: "statuses",
    title: "Clear watch statuses",
    description: "Clears Watching, Paused, Dropped and Watched, plus Continue Watching progress.",
  },
];

function DataManagementSettings() {
  const [confirming, setConfirming] = useState<DataClearAction | null>(null);
  const [busy, setBusy] = useState<DataClearAction | null>(null);
  const [confirmMatchReset, setConfirmMatchReset] = useState(false);

  const clearData = async (action: DataClearAction) => {
    setBusy(action);
    try {
      if (action === "search") {
        clearSearchHistory();
      } else if (action === "continue") {
        storage.clearContinue();
      } else if (action === "list") {
        storage.clearList();
        clearAllWatchlistFlags();
      } else {
        clearAllWatchStatuses();
      }
      setConfirming(null);
      notify.success("Saved data cleared");
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't clear the saved data."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title="History"
      description="Remove saved activity from this profile. Search history stays on this device and is never synced."
    >
      {DATA_CLEAR_ACTIONS.map(({ id, title, description }) => (
        <Row key={id} label={title} description={description}>
          {confirming === id ? (
            <>
              <span className="mr-1 hidden text-sm text-white/55 sm:inline">Are you sure?</span>
              <Btn
                variant="solid"
                disabled={busy !== null}
                onClick={() => void clearData(id)}
                className="h-9"
              >
                {busy === id ? "Clearing…" : "Confirm"}
              </Btn>
              <Btn disabled={busy !== null} onClick={() => setConfirming(null)} className="h-9">
                Cancel
              </Btn>
            </>
          ) : (
            <Btn
              aria-label={`Reset ${title.toLowerCase()}`}
              disabled={busy !== null}
              onClick={() => setConfirming(id)}
            >
              Reset
            </Btn>
          )}
        </Row>
      ))}
      <Row
        label="Soft reset match score"
        description="Halve how strongly your viewing history influences recommendations. Your history stays saved and can rebuild its influence over time."
      >
        {confirmMatchReset ? (
          <>
            <Btn
              variant="solid"
              disabled={busy !== null}
              onClick={() => {
                if (!resetMatchScore()) {
                  notify.error("Couldn't reset the match score.");
                  return;
                }
                setConfirmMatchReset(false);
                notify.success("Recommendation influence softened");
              }}
              className="h-9"
            >
              Confirm
            </Btn>
            <Btn
              disabled={busy !== null}
              onClick={() => setConfirmMatchReset(false)}
              className="h-9"
            >
              Cancel
            </Btn>
          </>
        ) : (
          <Btn disabled={busy !== null} onClick={() => setConfirmMatchReset(true)} className="h-9">
            Soft reset
          </Btn>
        )}
      </Row>
    </Section>
  );
}

function ContentPanel() {
  const { preferences, updatePreferences } = usePlayerPreferences();
  const update = (trailersStartMuted: boolean) => {
    try {
      updatePreferences({ trailersStartMuted });
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't save trailer settings."));
    }
  };

  return (
    <>
      <Section title="Trailers">
        <Row label="Start trailers muted">
          <Toggle
            label="Start trailers muted"
            checked={preferences.trailersStartMuted}
            onChange={update}
          />
        </Row>
      </Section>
      <HomeRowsSettings />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Experimental                                                       */
/* ------------------------------------------------------------------ */

function ExperimentalPanel() {
  const { user } = useAuth();
  const features = useExperimentalFeatures();

  const update = (value: Partial<typeof features>) => {
    if (!updateExperimentalFeatures(value)) {
      notify.error("Couldn't save experimental feature settings.");
    }
  };

  return (
    <Section
      title="Experimentals"
      description="Try features that are still being developed. Turn them off any time."
    >
      <Row label="Enable experimental features" description="Master switch for everything below.">
        <Toggle
          label="Enable experimental features"
          checked={features.enabled}
          onChange={(checked) => update({ enabled: checked })}
        />
      </Row>
      <Row
        label="Christmas mode"
        description={
          user?.isGuest
            ? "Sign in to unlock Christmas decorations."
            : "Show seasonal snow and decorations. Christmas logos stay visible when this is off."
        }
      >
        <Toggle
          label="Christmas mode"
          checked={features.christmasMode}
          disabled={!features.enabled || !!user?.isGuest}
          onChange={(checked) => update({ christmasMode: checked })}
        />
      </Row>
      <Row
        label="Surprise Me"
        description="Open a personalized movie, show, or anime recommendation from the right-click menu."
      >
        <Toggle
          label="Surprise Me"
          checked={features.surpriseMe}
          disabled={!features.enabled}
          onChange={(checked) => update({ surpriseMe: checked })}
        />
      </Row>
      <Row
        label="Personalized hero"
        description="Prioritize featured slides using your profile's match scores instead of trending order."
      >
        <Toggle
          label="Personalized hero"
          checked={features.personalizedHero}
          disabled={!features.enabled}
          onChange={(checked) => update({ personalizedHero: checked })}
        />
      </Row>
      <Row
        label="Spoiler shield"
        description="Hide episode titles, thumbnails and descriptions for episodes you haven't watched yet."
      >
        <Toggle
          label="Spoiler shield"
          checked={features.spoilerShield}
          disabled={!features.enabled}
          onChange={(checked) => update({ spoilerShield: checked })}
        />
      </Row>
      <Row
        label="Finish planner"
        description="Right-click any movie, show or anime to plan how many episodes you'll watch per day and see the exact date you'd finish."
      >
        <Toggle
          label="Finish planner"
          checked={features.finishPlanner}
          disabled={!features.enabled}
          onChange={(checked) => update({ finishPlanner: checked })}
        />
      </Row>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/*  Account                                                            */
/* ------------------------------------------------------------------ */

function ProfileSettings() {
  const { user } = useAuth();
  const profile = useActiveProfile();
  const navigate = useNavigate();
  const [name, setName] = useState(profile?.name ?? "");
  const [avatar, setAvatar] = useState(profile?.avatar ?? "");
  const [pinAction, setPinAction] = useState<"change" | "remove" | null>(null);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPin, setSavingPin] = useState(false);

  useEffect(() => {
    setName(profile?.name ?? "");
    setAvatar(profile?.avatar ?? "");
    setPinAction(null);
    setCurrentPin("");
    setNewPin("");
    setConfirmPin("");
  }, [profile?.id, profile?.name, profile?.avatar]);

  const editable = !!profile && !!user && !user.isGuest;

  const saveProfile = () => {
    if (!profile || !editable) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      notify.error("Enter a profile name.");
      return;
    }
    setSavingProfile(true);
    try {
      const updated = profileDb.update(profile.id, { name: trimmedName, avatar });
      if (!updated) throw new Error("The active profile could not be found.");
      setName(updated.name);
      setAvatar(updated.avatar);
      notify.success("Profile saved");
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't save the active profile."));
    } finally {
      setSavingProfile(false);
    }
  };

  const resetPinForm = () => {
    setPinAction(null);
    setCurrentPin("");
    setNewPin("");
    setConfirmPin("");
  };

  const savePin = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile || !editable || !pinAction) return;
    if (profile.hasPin && !/^\d{4,12}$/.test(currentPin)) {
      notify.error("Enter the current 4–12 digit PIN.");
      return;
    }
    if (pinAction === "change") {
      if (!/^\d{4,12}$/.test(newPin)) {
        notify.error("Your new PIN must contain 4–12 digits.");
        return;
      }
      if (newPin !== confirmPin) {
        notify.error("The new PINs don't match.");
        return;
      }
    }

    setSavingPin(true);
    try {
      await setProfilePin(
        profile.id,
        pinAction === "remove" ? null : newPin,
        currentPin || undefined,
      );
      notify.success(pinAction === "remove" ? "Profile PIN removed" : "Profile PIN saved");
      resetPinForm();
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't save the profile PIN."));
    } finally {
      setSavingPin(false);
    }
  };

  return (
    <Section
      title="Profile"
      description="Changes apply only to the profile you’re currently using."
    >
      {!profile ? (
        <Row label="No active profile" description="Choose a profile to manage its settings." />
      ) : (
        <>
          <div className="py-1">
            <div className="flex min-h-[72px] items-center gap-3.5 py-2">
              <button
                type="button"
                aria-label="Change profile picture"
                disabled={!editable}
                onClick={() =>
                  void navigate({
                    to: "/profiles",
                    search: { editActive: true, editAvatar: true, returnToSettings: true },
                  })
                }
                className="group relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-black text-2xl font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {avatar.startsWith("img:") ? (
                  <img
                    src={animateThumbsAvatarUrl(avatar.slice(4))}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  profile.name.trim().charAt(0).toUpperCase() || "P"
                )}
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                <label className="sr-only" htmlFor="active-profile-name">
                  Profile name
                </label>
                <input
                  id="active-profile-name"
                  value={name}
                  onChange={(event) => setName(event.target.value.slice(0, 24))}
                  maxLength={24}
                  autoComplete="nickname"
                  placeholder="Profile name"
                  disabled={!editable}
                  className="h-10 w-full min-w-0 max-w-[220px] flex-1 rounded-lg border-0 bg-[#202020] px-4 text-sm font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50"
                />
                <Btn
                  variant="solid"
                  onClick={saveProfile}
                  disabled={
                    !editable ||
                    !name.trim() ||
                    savingProfile ||
                    (name.trim() === profile.name && avatar === profile.avatar)
                  }
                  className="w-[75px] px-3"
                >
                  {savingProfile ? "Saving…" : "Save"}
                </Btn>
              </div>
            </div>

            {!editable && (
              <p className="mt-2 text-sm text-white/70">
                Sign in to change this profile’s name, picture, or PIN.
              </p>
            )}
          </div>

          <Row
            label="Profile PIN"
            description={
              profile.hasPin
                ? "A PIN is required when switching to this profile."
                : "Add a PIN to keep this profile private."
            }
          >
            {!pinAction && editable && (
              <>
                <Btn onClick={() => setPinAction("change")}>
                  <LockKeyhole size={16} /> {profile.hasPin ? "Change PIN" : "Add PIN"}
                </Btn>
                {profile.hasPin && (
                  <Btn variant="danger" onClick={() => setPinAction("remove")} className="px-3">
                    Remove
                  </Btn>
                )}
              </>
            )}
            {profile.hasPin && !pinAction && !editable && (
              <span className="text-sm font-semibold text-white/75">Set</span>
            )}
          </Row>

          {pinAction && editable && (
            <form onSubmit={savePin} className="grid max-w-md gap-3 py-4">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <LockKeyhole size={16} />
                {pinAction === "remove"
                  ? "Remove profile PIN"
                  : profile.hasPin
                    ? "Change profile PIN"
                    : "Add a profile PIN"}
              </div>
              {profile.hasPin && (
                <input
                  type="password"
                  value={currentPin}
                  onChange={(event) =>
                    setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 12))
                  }
                  placeholder="Current PIN"
                  inputMode="numeric"
                  autoComplete="current-password"
                  className={fieldClass}
                />
              )}
              {pinAction === "change" && (
                <>
                  <input
                    type="password"
                    value={newPin}
                    onChange={(event) =>
                      setNewPin(event.target.value.replace(/\D/g, "").slice(0, 12))
                    }
                    placeholder="New PIN (4–12 digits)"
                    inputMode="numeric"
                    autoComplete="new-password"
                    className={fieldClass}
                  />
                  <input
                    type="password"
                    value={confirmPin}
                    onChange={(event) =>
                      setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 12))
                    }
                    placeholder="Confirm new PIN"
                    inputMode="numeric"
                    autoComplete="new-password"
                    className={fieldClass}
                  />
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <Btn
                  variant={pinAction === "remove" ? "danger" : "solid"}
                  type="submit"
                  disabled={savingPin}
                >
                  {savingPin && <Spinner />}
                  {savingPin ? "Saving…" : pinAction === "remove" ? "Remove PIN" : "Save PIN"}
                </Btn>
                <Btn onClick={resetPinForm} disabled={savingPin}>
                  Cancel
                </Btn>
              </div>
            </form>
          )}
        </>
      )}
    </Section>
  );
}

function ProfilePanel() {
  const { user } = useAuth();
  const profile = useActiveProfile();
  return (
    <>
      <ProfileSettings />
      {user && !user.isGuest && profile && <HistoryCards />}
      <DataManagementSettings />
    </>
  );
}

function DataTransferSection({ uid, isGuest }: { uid: string; isGuest: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [pending, setPending] = useState<{ name: string; file: WatchWaveExport } | null>(null);
  const [mode, setMode] = useState<ImportMode>("merge");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  const exportAll = async () => {
    setExporting(true);
    setError("");
    try {
      const data = await buildExport(uid);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = exportFilename();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      notify.success("Your WatchWave data was exported.");
    } catch (e) {
      notify.error(friendlyError(e, "Couldn't export your data."));
    } finally {
      setExporting(false);
    }
  };

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    setError("");
    try {
      if (f.size > 25 * 1024 * 1024) throw new Error("That file is too large to import.");
      setPending({ name: f.name, file: parseExportFile(await f.text()) });
      setMode("merge");
    } catch (e) {
      setPending(null);
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const runImport = async () => {
    if (!pending) return;
    setImporting(true);
    setError("");
    try {
      const result = await applyImport(uid, pending.file, mode);
      await profileDb.retryHydrate();
      const extra = result.skipped.length
        ? ` ${result.skipped.length} profile(s) skipped — you already have the maximum.`
        : "";
      notify.success(`Import complete.${extra}`);
      setPending(null);
      setTimeout(() => window.location.reload(), 900);
    } catch (e) {
      setError(friendlyError(e, "Couldn't import your data."));
    } finally {
      setImporting(false);
    }
  };

  if (isGuest) {
    return (
      <Section title="Your data">
        <Row
          label="Export & import"
          description="Sign in to export or import your WatchWave data."
        />
      </Section>
    );
  }

  const counts = pending
    ? {
        profiles: pending.file.profiles.length,
        items: pending.file.listItems.length + pending.file.titleStates.length,
      }
    : null;

  return (
    <Section
      title="Your data"
      description="Download a backup of every profile — My List, likes, watch progress, history and settings — or bring one back in. PINs and connected accounts aren't included."
    >
      <Row label="Export everything" description="Saves a backup file to this device.">
        <Btn onClick={() => void exportAll()} disabled={exporting}>
          {exporting ? <Spinner /> : <Download size={16} />}
          {exporting ? "Exporting…" : "Export"}
        </Btn>
      </Row>
      <Row label="Import data" description="Restore from a WatchWave backup file.">
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-label="Choose a WatchWave backup file"
          onChange={(e) => void pickFile(e.target.files?.[0])}
        />
        <Btn onClick={() => fileRef.current?.click()} disabled={importing}>
          <Upload size={16} /> Import
        </Btn>
      </Row>
      {pending && counts && (
        <div className="grid max-w-xl gap-3 py-4">
          <p className="text-sm text-white">
            <span className="font-semibold">{pending.name}</span> — {counts.profiles} profile
            {counts.profiles === 1 ? "" : "s"}, {counts.items} saved item
            {counts.items === 1 ? "" : "s"}.
          </p>
          <div className="text-sm font-semibold text-white">
            What should happen to your current data?
          </div>
          <ChoiceButtons<ImportMode>
            label="Import mode"
            value={mode}
            onChange={setMode}
            options={[
              {
                id: "merge",
                label: "Merge",
                hint: "Keep what you have and add what's in the file",
              },
              {
                id: "replace",
                label: "Replace",
                hint: "Wipe current data and use the file instead",
              },
            ]}
          />
          <p className={`text-sm ${mode === "replace" ? "text-[#f0766a]" : "text-[#9b9b9b]"}`}>
            {mode === "merge"
              ? "Your current lists and progress stay; anything new in the file is added."
              : "Every profile's lists, likes, progress and history will be erased and replaced with the file. This can't be undone."}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Btn variant="solid" onClick={() => void runImport()} disabled={importing}>
              {importing && <Spinner />}
              {importing
                ? "Importing…"
                : mode === "replace"
                  ? "Replace my data"
                  : "Merge into my data"}
            </Btn>
            <Btn onClick={() => setPending(null)} disabled={importing}>
              Cancel
            </Btn>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="py-2 text-sm text-[#f0766a]">
          {error}
        </p>
      )}
    </Section>
  );
}

function AccountPanel() {
  const { user, changePassword, sendPasswordReset, deleteAccount, logout } = useAuth();
  const navigate = useNavigate();
  const { setMode, setNavigationStyle } = useDisplayMode();
  const { setCardStyle } = useCardStyle();
  const { updatePreferences } = usePlayerPreferences();

  // password form
  const [showPassword, setShowPassword] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [sendingReset, setSendingReset] = useState(false);

  // delete form
  const [showDelete, setShowDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [confirmRestoreDefaults, setConfirmRestoreDefaults] = useState(false);
  const [restoringDefaults, setRestoringDefaults] = useState(false);

  if (!user) {
    return (
      <Section title="Sign-in">
        <Row label="Not signed in" description="Sign in to manage your account." />
      </Section>
    );
  }

  // Guest / Google-only accounts don't have a password on file.
  const hasPassword =
    !user.isGuest && (user.hasPassword ?? (user.provider === "email" && !!user.email));
  const needsPassword = hasPassword;

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (next !== confirm) {
      setMsg({ kind: "err", text: "New passwords don't match." });
      return;
    }
    setBusy(true);
    try {
      await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setMsg({ kind: "ok", text: "Password updated. Use it next time you sign in." });
    } catch (err) {
      setMsg({ kind: "err", text: friendlyError(err) });
    } finally {
      setBusy(false);
    }
  };

  const emailReset = async (setPassword = false) => {
    if (!user.email) return;
    setSendingReset(true);
    try {
      await sendPasswordReset(user.email);
      if (setPassword) {
        try {
          sessionStorage.setItem("ww_settings_return_to", "/profile");
        } catch {
          /* browser history still returns to Settings */
        }
        await navigate({ to: "/reset-password" });
      } else {
        notify.success("Reset link sent", { description: `Check ${user.email} for instructions.` });
      }
    } catch (err) {
      notify.error(friendlyError(err), err);
    } finally {
      setSendingReset(false);
    }
  };

  const canConfirmDelete =
    confirmText.trim().toUpperCase() === "DELETE" && (!needsPassword || deletePassword.length > 0);

  const submitDelete = async () => {
    if (!canConfirmDelete) return;
    setDeleting(true);
    try {
      await deleteAccount(needsPassword ? deletePassword : undefined);
      notify.success("Account deleted", {
        description: "Your account and data have been removed.",
      });
      try {
        await logout();
      } catch {
        /* already signed out */
      }
      if (typeof window !== "undefined") window.location.href = "/";
    } catch (err) {
      notify.error(friendlyError(err), err);
    } finally {
      setDeleting(false);
    }
  };

  const closeDelete = () => {
    setShowDelete(false);
    setDeletePassword("");
    setConfirmText("");
  };

  const restoreDefaults = () => {
    setRestoringDefaults(true);
    try {
      setMode("auto");
      setNavigationStyle("normal");
      setCardStyle("auto");
      updatePreferences(DEFAULT_PLAYER_PREFERENCES);
      const rowsRestored = resetHomeRowPreferences();
      const featuresRestored = updateExperimentalFeatures({
        enabled: true,
        christmasMode: true,
        surpriseMe: true,
        personalizedHero: true,
        spoilerShield: false,
        finishPlanner: false,
      });
      removeItemSafe("finishPlanner:prefs");
      if (!rowsRestored || !featuresRestored) {
        throw new Error("Some settings couldn't be restored. Please try again.");
      }
      setConfirmRestoreDefaults(false);
      notify.success("Settings restored to defaults");
    } catch (error) {
      notify.error(friendlyError(error, "Couldn't restore settings to defaults."));
    } finally {
      setRestoringDefaults(false);
    }
  };

  return (
    <>
      <Section title="Sign-in">
        {user.email && (
          <Row label="Email">
            <span className="max-w-[11rem] truncate text-sm font-bold text-white sm:max-w-xs">
              {user.email}
            </span>
          </Row>
        )}

        {hasPassword ? (
          <Row label="Password" description="Enter your current password to set a new one.">
            <Btn
              aria-expanded={showPassword}
              onClick={() => {
                setShowPassword((v) => !v);
                setMsg(null);
              }}
            >
              {showPassword ? "Close" : "Change"}
            </Btn>
          </Row>
        ) : (
          <Row
            label="Password"
            description={
              user.isGuest
                ? "You're browsing as a guest — sign in to manage your password."
                : user.email
                  ? "Set a password using a verified recovery code sent to your email."
                  : "This account has no email address for password recovery."
            }
          >
            <span className="text-sm font-bold text-[#9b9b9b]">Not set</span>
            {!user.isGuest && !!user.email && (
              <Btn onClick={() => void emailReset(true)} disabled={sendingReset}>
                {sendingReset ? "Sending…" : "Set"}
              </Btn>
            )}
          </Row>
        )}

        {hasPassword && showPassword && (
          <form onSubmit={submitPassword} className="grid max-w-md gap-3 py-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/60">
              <KeyRound size={16} /> Change password
            </div>
            <input
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              className={fieldClass}
            />
            <input
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder="New password (min. 6 chars)"
              autoComplete="new-password"
              className={fieldClass}
            />
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Confirm new password"
              autoComplete="new-password"
              className={fieldClass}
            />
            {msg && (
              <div
                role="alert"
                className={`rounded-sm border-l-2 px-3 py-2 text-sm ${
                  msg.kind === "ok"
                    ? "border-emerald-400 bg-emerald-500/10 text-emerald-300"
                    : "border-[#ffb020] bg-[#ffb020]/10 text-[#ffb020]"
                }`}
              >
                {msg.text}
              </div>
            )}
            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
              <Btn type="submit" variant="solid" disabled={busy || !current || !next || !confirm}>
                {busy && <Spinner />}
                {busy ? "Saving…" : "Update password"}
              </Btn>
              <Btn onClick={() => void emailReset()} disabled={sendingReset}>
                {sendingReset ? "Sending…" : "Email me a reset link instead"}
              </Btn>
            </div>
          </form>
        )}
      </Section>

      <Section>
        <Row
          danger
          label="Delete account"
          description="Permanently delete your account, your username reservation, and your saved profile data. This can't be undone."
        >
          {!showDelete && (
            <Btn variant="danger" onClick={() => setShowDelete(true)}>
              <Trash2 size={16} /> Delete
            </Btn>
          )}
        </Row>

        {showDelete && (
          <div className="grid max-w-md gap-3 py-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#f0766a]">
              <AlertTriangle size={16} /> This permanently removes your account
            </div>
            {needsPassword && (
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Current password"
                autoComplete="current-password"
                className={fieldClass}
              />
            )}
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder='Type "DELETE" to confirm'
              className={`${fieldClass} tracking-wide focus:border-[#f0766a]`}
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Btn variant="solid" onClick={submitDelete} disabled={!canConfirmDelete || deleting}>
                {deleting && <Spinner />}
                {deleting ? "Deleting…" : "Permanently delete"}
              </Btn>
              <Btn onClick={closeDelete} disabled={deleting}>
                Cancel
              </Btn>
            </div>
            {user.isGuest && (
              <p className="text-xs text-white/70">Guest data is stored only on this device.</p>
            )}
            {!needsPassword && !user.isGuest && (
              <p className="text-xs text-white/70">You'll be asked to confirm with Google.</p>
            )}
          </div>
        )}
      </Section>

      <DataTransferSection uid={user.uid} isGuest={user.isGuest} />

      <Section title="Restore changes">
        <Row
          label="Restore settings defaults"
          description="Reset appearance, playback, home rows and experimental settings. Your profile, account and watch history won't be changed."
        >
          {confirmRestoreDefaults ? (
            <>
              <Btn variant="solid" onClick={restoreDefaults} disabled={restoringDefaults}>
                {restoringDefaults ? "Restoring…" : "Restore defaults"}
              </Btn>
              <Btn onClick={() => setConfirmRestoreDefaults(false)} disabled={restoringDefaults}>
                Cancel
              </Btn>
            </>
          ) : (
            <Btn onClick={() => setConfirmRestoreDefaults(true)}>Restore changes</Btn>
          )}
        </Row>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Discord Rich Presence (desktop shell only)                         */
/* ------------------------------------------------------------------ */

/**
 * The desktop shell owns Discord RPC in its main process. The site only shows
 * this panel when that bridge exists, and persists the same localStorage key
 * the shell's presence tracker reads (`ww_discord_presence_v1`).
 */
type DiscordPresenceSettings = {
  enabled: boolean;
  anonymous: boolean;
  showPoster: boolean;
  showEpisodeNumber: boolean;
  showTime: "off" | "elapsed" | "remaining";
  showButton: boolean;
  hideWhenPausedMinutes: number;
  alwaysAnonymousLiveSports: boolean;
  idleTimeoutMinutes: number;
};

const DISCORD_PRESENCE_KEY = "ww_discord_presence_v1";
const DISCORD_PRESENCE_DEFAULTS: DiscordPresenceSettings = {
  enabled: true,
  anonymous: true,
  showPoster: true,
  showEpisodeNumber: true,
  showTime: "elapsed",
  showButton: true,
  hideWhenPausedMinutes: 0,
  alwaysAnonymousLiveSports: true,
  idleTimeoutMinutes: 0,
};

/**
 * Mirror the desktop default RPC so the page renders the same starting state
 * users see after a fresh install: RPC on, anonymous on live/sports, never idle.
 */
export const DISCORD_DEFAULT_PRESENCE: Omit<DiscordPresenceSettings, "enabled"> = {
  anonymous: true,
  showPoster: true,
  showEpisodeNumber: true,
  showTime: "elapsed",
  showButton: true,
  hideWhenPausedMinutes: 0,
  alwaysAnonymousLiveSports: true,
  idleTimeoutMinutes: 0,
};

const DISCORD_TIME_OPTIONS: { id: DiscordPresenceSettings["showTime"]; label: string }[] = [
  { id: "elapsed", label: "Elapsed" },
  { id: "remaining", label: "Remaining" },
  { id: "off", label: "Off" },
];

type PresenceBridge = {
  getStatus: () => Promise<{ connected: boolean }>;
  clear: () => Promise<void>;
  onStatus: (callback: (status: { connected: boolean }) => void) => () => void;
  /** Present only on newer desktop builds; older ones ignore settings. */
  patch?: (settings: {
    anonymous: boolean;
    alwaysAnonymousLiveSports: boolean;
    idleTimeoutMinutes: number;
  }) => Promise<void>;
};

function discordBridge(): PresenceBridge | null {
  if (typeof window === "undefined") return null;
  const presence = (window as unknown as { watchwave?: { presence?: PresenceBridge } }).watchwave
    ?.presence;
  return presence && typeof presence.onStatus === "function" ? presence : null;
}

function numberInRange(value: unknown, fallback: number, max = 240): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(0, number));
}

function readDiscordSettings(): DiscordPresenceSettings {
  if (typeof window === "undefined") return { ...DISCORD_PRESENCE_DEFAULTS };
  try {
    const raw = window.localStorage.getItem(DISCORD_PRESENCE_KEY);
    if (!raw) return { ...DISCORD_PRESENCE_DEFAULTS };
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const bool = (key: keyof DiscordPresenceSettings) =>
      typeof saved[key] === "boolean"
        ? (saved[key] as boolean)
        : (DISCORD_PRESENCE_DEFAULTS[key] as boolean);
    const time = saved.showTime;
    return {
      enabled: bool("enabled"),
      anonymous: bool("anonymous"),
      showPoster: bool("showPoster"),
      showEpisodeNumber: bool("showEpisodeNumber"),
      showTime:
        time === "off" || time === "elapsed" || time === "remaining"
          ? time
          : DISCORD_PRESENCE_DEFAULTS.showTime,
      showButton: bool("showButton"),
      hideWhenPausedMinutes: numberInRange(
        saved.hideWhenPausedMinutes,
        DISCORD_PRESENCE_DEFAULTS.hideWhenPausedMinutes,
      ),
      alwaysAnonymousLiveSports: bool("alwaysAnonymousLiveSports"),
      idleTimeoutMinutes: numberInRange(
        saved.idleTimeoutMinutes,
        DISCORD_PRESENCE_DEFAULTS.idleTimeoutMinutes,
      ),
    };
  } catch {
    return { ...DISCORD_PRESENCE_DEFAULTS };
  }
}

function writeDiscordSettings(next: DiscordPresenceSettings): void {
  try {
    window.localStorage.setItem(DISCORD_PRESENCE_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

function DiscordPanel() {
  const bridge = discordBridge();
  const [settings, setSettings] = useState<DiscordPresenceSettings>(readDiscordSettings);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!bridge) return;
    const unsubscribe = bridge.onStatus((status) => setConnected(status.connected));
    void bridge
      .getStatus()
      .then((status) => setConnected(status.connected))
      .catch(() => undefined);
    return () => unsubscribe();
  }, [bridge]);

  if (!bridge) {
    return (
      <Section
        title="Discord"
        description="Rich Presence is available in the WatchWave desktop app, where Discord runs alongside it."
      >
        <Row label="Status" description="Open the WatchWave desktop app to turn this on." />
      </Section>
    );
  }

  const update = (patch: Partial<DiscordPresenceSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    writeDiscordSettings(next);
    if (patch.enabled === false) {
      void bridge.clear();
    } else if (bridge && settings.enabled) {
      void bridge.patch?.({
        anonymous: next.anonymous,
        alwaysAnonymousLiveSports: next.alwaysAnonymousLiveSports,
        idleTimeoutMinutes: next.idleTimeoutMinutes,
      });
    }
  };

  return (
    <div data-ww-discord-settings="" className="contents">
      <Section
        title="Discord"
        description="Shows your WatchWave activity on your Discord profile. Discord must be running on this PC; titles playing inside the video player only appear once the site reports them."
      >
        <Row label="Connection" description="Whether the desktop app can talk to Discord.">
          <span className={`text-sm font-bold ${connected ? "text-white" : "text-[#9b9b9b]"}`}>
            {connected ? "Connected" : "Not connected"}
          </span>
        </Row>
        <Row label="Rich presence" description="Show your WatchWave activity on Discord.">
          <Toggle
            label="Rich presence"
            checked={settings.enabled}
            onChange={(enabled) => update({ enabled })}
          />
        </Row>
        <Row
          label="Anonymous mode"
          description="Hide what you're watching; only the WatchWave logo is shown."
        >
          <Toggle
            label="Anonymous mode"
            checked={settings.anonymous}
            onChange={(anonymous) => update({ anonymous })}
          />
        </Row>
        <Row
          label="Show title poster"
          description="Use the title's poster art as the Discord image."
        >
          <Toggle
            label="Show title poster"
            checked={settings.showPoster}
            onChange={(showPoster) => update({ showPoster })}
          />
        </Row>
        <Row
          stack
          label="Time display"
          description="Show how long you've been watching, or time left."
        >
          <ChoiceButtons
            label="Time display"
            value={settings.showTime}
            onChange={(showTime) => update({ showTime })}
            options={DISCORD_TIME_OPTIONS}
          />
        </Row>
        <Row label="WatchWave button" description="Add a button that opens watchwave.pro.">
          <Toggle
            label="WatchWave button"
            checked={settings.showButton}
            onChange={(showButton) => update({ showButton })}
          />
        </Row>
        <Row
          label="Always anonymous on live & sports"
          description="Never show live or sports titles to other people."
        >
          <Toggle
            label="Always anonymous on live & sports"
            checked={settings.alwaysAnonymousLiveSports}
            onChange={(alwaysAnonymousLiveSports) => update({ alwaysAnonymousLiveSports })}
          />
        </Row>
        <Row
          stack
          label="Hide when paused"
          description="Clear presence after being paused this long (0 = never)."
        >
          <input
            type="number"
            min={0}
            max={240}
            value={settings.hideWhenPausedMinutes}
            onChange={(event) =>
              update({
                hideWhenPausedMinutes: numberInRange(Number(event.target.value), 0),
              })
            }
            aria-label="Hide when paused minutes"
            className={`${fieldClass} w-24`}
          />
          <span className="text-sm font-semibold text-[#9b9b9b]">min</span>
        </Row>
        <Row
          stack
          label="Idle timeout"
          description="Clear presence after this much inactivity (0 = never)."
        >
          <input
            type="number"
            min={0}
            max={240}
            value={settings.idleTimeoutMinutes}
            onChange={(event) =>
              update({
                idleTimeoutMinutes: numberInRange(Number(event.target.value), 0),
              })
            }
            aria-label="Idle timeout minutes"
            className={`${fieldClass} w-24`}
            defaultValue={0}
          />
          <span className="text-sm font-semibold text-[#9b9b9b]">min</span>
        </Row>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page shell                                                         */
/* ------------------------------------------------------------------ */

type Tab =
  | "profile"
  | "integrations"
  | "player"
  | "appearance"
  | "content"
  | "experimentals"
  | "discord"
  | "about"
  | "account";

const TABS: { id: Tab; label: string; Icon: typeof User }[] = [
  { id: "profile", label: "Profile", Icon: User },
  { id: "integrations", label: "Integrations", Icon: Link2 },
  { id: "player", label: "Player", Icon: Play },
  { id: "appearance", label: "Appearance", Icon: Paintbrush },
  { id: "content", label: "Content", Icon: LayoutGrid },
  { id: "experimentals", label: "Experimentals", Icon: FlaskConical },
  { id: "about", label: "About", Icon: Info },
  { id: "account", label: "Account", Icon: User },
];

const DISCORD_TAB: { id: Tab; label: string; Icon: typeof User } = {
  id: "discord",
  label: "Discord",
  Icon: Headphones,
};

const SEARCH_INDEX: { tab: Tab; label: string }[] = [
  { tab: "profile", label: "Profile name" },
  { tab: "profile", label: "Profile picture" },
  { tab: "profile", label: "Profile PIN" },
  { tab: "profile", label: "Add PIN" },
  { tab: "profile", label: "Change PIN" },
  { tab: "profile", label: "History" },
  { tab: "profile", label: "Activity" },
  { tab: "profile", label: "Top genres" },
  { tab: "profile", label: "Watch streak" },
  { tab: "account", label: "Email" },
  { tab: "account", label: "Password" },
  { tab: "account", label: "Change password" },
  { tab: "account", label: "Delete account" },
  { tab: "account", label: "Danger zone" },
  { tab: "integrations", label: "WatchWave cloud sync" },
  { tab: "player", label: "Autoplay" },
  { tab: "player", label: "Start muted" },
  { tab: "player", label: "Show next up info" },
  { tab: "player", label: "Hide controls" },
  { tab: "player", label: "Default quality" },
  { tab: "appearance", label: "Screen layout" },
  { tab: "appearance", label: "Card style" },
  { tab: "appearance", label: "Navigation style" },
  { tab: "appearance", label: "Dock" },
  { tab: "content", label: "Home rows" },
  { tab: "content", label: "Start trailers muted" },
  { tab: "profile", label: "Clear search history" },
  { tab: "profile", label: "Clear Continue Watching" },
  { tab: "profile", label: "Clear My List" },
  { tab: "profile", label: "Clear watch statuses" },
  { tab: "profile", label: "Reset match score" },
  { tab: "about", label: "Terms of use" },
  { tab: "about", label: "Privacy policy" },
  { tab: "experimentals", label: "Experimentals" },
  { tab: "experimentals", label: "Surprise Me" },
  { tab: "experimentals", label: "Spoiler shield" },
  { tab: "experimentals", label: "Finish planner" },
  { tab: "discord", label: "Discord Rich Presence" },
  { tab: "discord", label: "Discord anonymous mode" },
  { tab: "discord", label: "Discord time display" },
  { tab: "discord", label: "Discord idle timeout" },
];

function ProfilePage() {
  const [tab, setTab] = useState<Tab>("profile");
  // The Discord tab only exists inside the desktop shell, which exposes the
  // presence bridge before the page runs.
  const [hasDiscordBridge, setHasDiscordBridge] = useState(false);
  useEffect(() => {
    const available = !!discordBridge();
    setHasDiscordBridge(available);
    // Tell the desktop shell's legacy settings injector that this build has
    // its own Discord tab, so it must not add a second one.
    if (available && typeof window !== "undefined") {
      (window as unknown as { __wwDiscordSettingsNative?: boolean }).__wwDiscordSettingsNative =
        true;
    }
  }, []);
  const tabs = useMemo(
    () => (hasDiscordBridge ? [...TABS, DISCORD_TAB] : TABS),
    [hasDiscordBridge],
  );
  const [query, setQuery] = useState("");
  // Mobile only: false = show the list of tabs, true = show the opened tab's page.
  const [mobileDetail, setMobileDetail] = useState(false);
  const settingsViewHistory = useRef<{ tab: Tab; query: string; mobileDetail: boolean }[]>([]);
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  // Closing navigates away, which would unmount the sheet on a hard cut. Hold
  // the route for one short beat so it can ease out first.
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const closeSettings = useCallback(
    (returnHome = false) => {
      if (closingRef.current) return;
      closingRef.current = true;
      setClosing(true);
      window.setTimeout(() => {
        if (returnHome) void navigate({ to: "/", replace: true });
        else if (window.history.length > 1) window.history.back();
        else void navigate({ to: "/" });
      }, 240);
    },
    [navigate],
  );
  const goBack = useCallback(() => {
    const previous = settingsViewHistory.current.pop();
    if (previous) {
      setTab(previous.tab);
      setQuery(previous.query);
      setMobileDetail(previous.mobileDetail);
    } else {
      setQuery("");
      setMobileDetail(false);
    }
  }, []);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    // On phones the fixed full-screen sheet already blocks the background from
    // scrolling; locking html/body overflow there too just makes the browser's
    // address bar snap and briefly clips the 100dvh hero behind it.
    if (window.matchMedia("(min-width: 768px)").matches) {
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSettings();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
      previousFocus?.focus();
    };
  }, [navigate, closeSettings]);

  useEffect(() => {
    const onAndroidBack = (event: Event) => {
      if (event.defaultPrevented) return;
      const otherDialogIsOpen = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
      ).some((dialog) => {
        if (dialog === dialogRef.current) return false;
        const style = window.getComputedStyle(dialog);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          dialog.getClientRects().length > 0
        );
      });
      if (otherDialogIsOpen) return;

      event.preventDefault();
      if (mobileDetail || query.trim() || settingsViewHistory.current.length > 0) {
        goBack();
        return;
      }
      closeSettings();
    };
    window.addEventListener("watchwave:android-back", onAndroidBack);
    return () => window.removeEventListener("watchwave:android-back", onAndroidBack);
  }, [closeSettings, goBack, mobileDetail, query]);

  // Always start a freshly opened page at the top.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [tab, mobileDetail]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const containWheel = (event: WheelEvent) => {
      const target = event.target;
      const scrollPanel =
        target instanceof Element ? target.closest<HTMLElement>("[data-settings-scroll]") : null;
      if (!scrollPanel) {
        event.preventDefault();
        return;
      }
      const atTop = scrollPanel.scrollTop <= 0;
      const atBottom =
        scrollPanel.scrollTop + scrollPanel.clientHeight >= scrollPanel.scrollHeight - 1;
      if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
        event.preventDefault();
      }
    };
    overlay.addEventListener("wheel", containWheel, { capture: true, passive: false });
    return () => overlay.removeEventListener("wheel", containWheel, true);
  }, []);

  const q = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      q
        ? SEARCH_INDEX.filter(
            (entry) =>
              (hasDiscordBridge || entry.tab !== "discord") &&
              entry.label.toLowerCase().includes(q),
          )
        : [],
    [q, hasDiscordBridge],
  );

  const tabLabel = (id: Tab) => tabs.find((t) => t.id === id)?.label ?? "";

  const openTab = (id: Tab) => {
    if (tab !== id || query || !mobileDetail) {
      settingsViewHistory.current.push({ tab, query, mobileDetail });
    }
    setTab(id);
    setQuery("");
    setMobileDetail(true);
  };

  // On phones the page is either the tab list or a single opened page.
  const mobileShowsPage = mobileDetail || !!q;
  const mobileTitle = q ? "Search" : tabLabel(tab);

  return (
    <div
      ref={overlayRef}
      className={`${
        closing ? "ww-sheet-out" : "ww-page-enter"
      } fixed inset-0 z-[150] overflow-hidden bg-black/60 md:flex md:items-center md:justify-center md:px-4 md:py-6`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSettings();
      }}
    >
      {hasDiscordBridge && <span data-ww-discord-settings-support="" hidden />}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        className="mx-auto flex h-dvh max-h-dvh w-full flex-col overflow-hidden pt-[var(--safe-top,0px)] border border-white/[0.06] bg-[#171717] text-white outline-none md:h-[min(820px,calc(100dvh-48px))] md:max-h-[calc(100dvh-48px)] md:w-[min(1240px,96vw)] md:rounded-2xl"
        style={{ fontFamily: SETTINGS_FONT, letterSpacing: "-0.01em" }}
      >
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] pl-4 pr-3 md:h-16 md:border-b-0 md:pl-6 md:pr-4">
          <div className="flex min-w-0 items-center gap-1">
            {mobileShowsPage && (
              <button
                type="button"
                aria-label="Back to settings"
                onClick={goBack}
                className="-ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white transition-colors duration-150 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <ArrowLeft size={20} />
              </button>
            )}
            <h1 id="settings-title" className="truncate text-2xl font-extrabold tracking-[-0.01em]">
              <span className={mobileShowsPage ? "hidden md:inline" : ""}>Settings</span>
              {mobileShowsPage && <span className="text-xl md:hidden">{mobileTitle}</span>}
            </h1>
          </div>
          <Link
            to="/"
            aria-label="Close settings"
            onClick={(event) => {
              event.preventDefault();
              closeSettings();
            }}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white transition-colors duration-150 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <X size={18} />
          </Link>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pb-4 pt-3 md:flex-row md:gap-6 md:px-6 md:pb-6">
          {/* Sidebar on desktop; full-screen tab list on mobile */}
          <aside
            className={`w-full shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex md:w-[200px] md:flex-col ${
              mobileDetail && !q ? "hidden" : "flex flex-col"
            } ${mobileShowsPage ? "" : "min-h-0 flex-1 overflow-y-auto md:flex-none md:overflow-visible"}`}
          >
            <div className="relative shrink-0">
              <Search
                size={20}
                className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-white"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search settings"
                className="h-10 w-full rounded-full bg-[#2d2d2d] px-10 text-center text-sm font-bold text-white placeholder-[#9b9b9b] outline-none transition focus-visible:ring-2 focus-visible:ring-white/70 md:h-9"
              />
            </div>

            <nav
              aria-label="Settings sections"
              className={`mt-3 flex-col md:mt-2 md:flex md:flex-1 ${q ? "hidden" : "flex"}`}
            >
              {tabs.map(({ id, label, Icon }) => {
                const active = !q && tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => openTab(id)}
                    className={`group flex h-12 w-full shrink-0 items-center gap-3 whitespace-nowrap border-b border-white/[0.06] px-1 text-left text-base font-bold transition-colors duration-150 last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 md:h-9 md:gap-2 md:rounded-full md:border-b-0 md:px-3 md:text-sm ${
                      id === "account" ? "md:mt-auto" : ""
                    } ${
                      active ? "text-white md:bg-[#353535]" : "text-white hover:bg-white/[0.06]"
                    }`}
                  >
                    <Icon
                      size={20}
                      strokeWidth={2}
                      className="shrink-0 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-hover:-rotate-6 group-active:scale-90 motion-reduce:transition-none md:h-[18px] md:w-[18px]"
                    />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <ChevronRight size={18} className="shrink-0 text-white/40 md:hidden" />
                  </button>
                );
              })}
            </nav>
          </aside>

          <main
            ref={mainRef}
            data-settings-scroll
            className={`min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:block md:pr-3 md:pt-0 ${
              mobileShowsPage ? "block" : "hidden"
            }`}
          >
            {q ? (
              <div key="search" className="ww-motion-enter">
                <Section title="Search results">
                  {results.length === 0 ? (
                    <Row label={`No settings match "${query.trim()}"`} />
                  ) : (
                    results.map((entry) => (
                      <button
                        key={`${entry.tab}:${entry.label}`}
                        type="button"
                        onClick={() => openTab(entry.tab)}
                        className="flex min-h-12 w-full items-center gap-4 border-b border-[#2c2c2c] py-2 text-left transition last:border-b-0 hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 md:min-h-14 md:py-3"
                      >
                        <span className="min-w-0 flex-1 text-sm font-bold text-white">
                          {entry.label}
                        </span>
                        <span className="shrink-0 text-sm font-semibold text-white/50">
                          {tabLabel(entry.tab)}
                        </span>
                      </button>
                    ))
                  )}
                </Section>
              </div>
            ) : (
              <div key={tab} className="ww-motion-enter">
                {tab === "profile" && <ProfilePanel />}
                {tab === "account" && <AccountPanel />}
                {tab === "integrations" && <IntegrationsPanel />}
                {tab === "player" && <PlayerPanel />}
                {tab === "appearance" && <AppearancePanel />}
                {tab === "content" && <ContentPanel />}
                {tab === "experimentals" && <ExperimentalPanel />}
                {tab === "discord" && <DiscordPanel />}
                {tab === "about" && <AboutPanel />}
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
