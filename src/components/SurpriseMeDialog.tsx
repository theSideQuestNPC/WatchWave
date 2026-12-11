import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Dice5, Play, RotateCw, Star, X } from "lucide-react";
import { api, type MediaItem } from "@/lib/api";
import { useTitleModalActions } from "@/lib/titleModalContext";
import { getMatchPercentile } from "@/lib/recommendationEngine";
import { useAuth } from "@/lib/authContext";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type Phase = "rolling" | "landing" | "shown" | "error";

/* ---------- helpers ---------- */

const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const LOAD_ERROR = "We couldn't load any titles. Check your connection and try again.";

// Dice timing (ms). One full roll = 2400, landing = 1200, then the dice fades out.
const ROLL_FALLBACK_MS = 3300;
const REVEAL_AFTER_LAND_MS = 1700;

/** Matte buttons: flat dark surface with a soft light along the top edge. */
const MATTE: React.CSSProperties = {
  background: "linear-gradient(180deg, #3a3a3c 0%, #2c2c2e 100%)",
  boxShadow:
    "inset 0 1px 0 rgba(255,255,255,0.13), inset 0 -1px 0 rgba(0,0,0,0.4), 0 2px 6px rgba(0,0,0,0.45)",
};
const MATTE_RED: React.CSSProperties = {
  background: "linear-gradient(180deg, #ee111c 0%, #cf0711 100%)",
  boxShadow:
    "inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(0,0,0,0.3), 0 2px 8px rgba(229,9,20,0.25)",
};

/** Dice faces: opposite sides add up to 7. Values are 3x3 grid cell indexes. */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const FACES: { value: number; transform: string }[] = [
  { value: 5, transform: "translateZ(48px)" },
  { value: 2, transform: "rotateY(180deg) translateZ(48px)" },
  { value: 3, transform: "rotateY(90deg) translateZ(48px)" },
  { value: 4, transform: "rotateY(-90deg) translateZ(48px)" },
  { value: 6, transform: "rotateX(90deg) translateZ(48px)" },
  { value: 1, transform: "rotateX(-90deg) translateZ(48px)" },
];

/** Solid inner cube: fills the gaps at the rounded edges so the dice never shows through. */
const CORE: string[] = [
  "translateZ(45px)",
  "rotateY(180deg) translateZ(45px)",
  "rotateY(90deg) translateZ(45px)",
  "rotateY(-90deg) translateZ(45px)",
  "rotateX(90deg) translateZ(45px)",
  "rotateX(-90deg) translateZ(45px)",
];

function readMeta(item: MediaItem) {
  const r = item as unknown as Record<string, unknown>;
  const rawRating = Number(r.rating ?? r.vote_average ?? r.score);
  const overview =
    typeof r.overview === "string"
      ? r.overview
      : typeof r.description === "string"
        ? r.description
        : "";
  return {
    rating: Number.isFinite(rawRating) && rawRating > 0 ? rawRating : null,
    overview: overview.trim(),
  };
}

function typeLabel(type: string) {
  if (type === "tv") return "SERIES";
  return String(type).toUpperCase();
}

function Dice({ phase, onRollEnd }: { phase: "rolling" | "landing"; onRollEnd: () => void }) {
  return (
    <div className="sm-scene" aria-hidden="true">
      <div className={`sm-bounce ${phase}`}>
        <div className="sm-tilt">
          <div className={`sm-dice ${phase}`} onAnimationIteration={onRollEnd}>
            {CORE.map((transform, i) => (
              <div key={`core-${i}`} className="sm-core" style={{ transform }} />
            ))}
            {FACES.map(({ value, transform }) => (
              <div key={value} className="sm-face" style={{ transform }}>
                {Array.from({ length: 9 }, (_, cell) => (
                  <span key={cell} className={PIPS[value].includes(cell) ? "sm-pip" : undefined} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- component ---------- */

export function SurpriseMeDialog({ open, onOpenChange }: Props) {
  const { user } = useAuth();
  const { open: openTitle } = useTitleModalActions();

  const [items, setItems] = useState<MediaItem[]>([]);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("rolling");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [rolls, setRolls] = useState(0);

  const landRequested = useRef(false);
  const fallbackTimer = useRef<number | undefined>(undefined);
  const seen = useRef<Set<number>>(new Set());

  /* ----- dice timing: land only at the end of a full roll so it is seamless ----- */
  const goLanding = useCallback(() => {
    if (!landRequested.current) return;
    landRequested.current = false;
    window.clearTimeout(fallbackTimer.current);
    setPhase((p) => (p === "rolling" ? "landing" : p));
  }, []);

  const requestLand = useCallback(() => {
    landRequested.current = true;
    window.clearTimeout(fallbackTimer.current);
    // Safety net (e.g. reduced motion: no animation events fire)
    fallbackTimer.current = window.setTimeout(goLanding, ROLL_FALLBACK_MS);
  }, [goLanding]);

  /* ----- data ----- */
  useEffect(() => {
    let active = true;
    window.clearTimeout(fallbackTimer.current);
    landRequested.current = false;
    seen.current = new Set();
    setItems([]);
    setIndex(0);
    setError("");
    setRolls(0);
    setPhase("rolling");

    if (!open) {
      return () => {
        active = false;
      };
    }

    void Promise.allSettled([
      api.trending("week"),
      api.popularMovies(1),
      api.popularTv(1),
      api.popularAnime(1),
    ])
      .then((results) => {
        if (!active) return;
        const catalog = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
        const unique = Array.from(
          new Map(catalog.map((item) => [`${item.type}:${item.id}`, item])).values(),
        ).filter((item) => item.poster);

        // Top 10 best matches, lightly shuffled so every roll feels fresh
        const ranked = unique
          .map((item) => ({
            item,
            score: (user?.isGuest ? 0 : getMatchPercentile(item)) + Math.random() * 18,
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
          .map(({ item }) => item);

        if (ranked.length === 0) {
          setError(LOAD_ERROR);
          setPhase("error");
          return;
        }
        const first = Math.floor(Math.random() * ranked.length);
        seen.current = new Set([first]);
        setItems(ranked);
        setIndex(first);
        requestLand();
      })
      .catch(() => {
        if (!active) return;
        setError(LOAD_ERROR);
        setPhase("error");
      });

    return () => {
      active = false;
      window.clearTimeout(fallbackTimer.current);
    };
  }, [open, attempt, requestLand, user?.isGuest]);

  /* ----- landing -> reveal ----- */
  useEffect(() => {
    if (phase !== "landing") return;
    const t = window.setTimeout(() => setPhase("shown"), REVEAL_AFTER_LAND_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  /* ----- derived ----- */
  const n = items.length;
  const current = items[index];
  const match = current && !user?.isGuest ? getMatchPercentile(current) : null;
  const meta = current ? readMeta(current) : null;
  const shown = phase === "shown" && !!current;

  // Preload the chosen poster while the dice is rolling
  useEffect(() => {
    if (!current?.poster) return;
    const img = new Image();
    img.src = current.poster;
  }, [current]);

  /* ----- actions ----- */
  const openCurrent = useCallback(() => {
    if (!current) return;
    openTitle(current.type, current.id, undefined, false, false, undefined, current);
    onOpenChange(false);
  }, [current, openTitle, onOpenChange]);

  const rollAgain = useCallback(() => {
    if (phase !== "shown" || n < 2) return;
    let pool = items.map((_, i) => i).filter((i) => !seen.current.has(i));
    if (pool.length === 0) {
      seen.current = new Set([index]);
      pool = items.map((_, i) => i).filter((i) => i !== index);
    }
    const next = pool[Math.floor(Math.random() * pool.length)];
    seen.current.add(next);
    setIndex(next);
    setRolls((r) => r + 1);
    setPhase("rolling");
    requestLand();
  }, [phase, n, items, index, requestLand]);

  /* ----- keyboard (TV D-pad friendly) ----- */
  useEffect(() => {
    if (!open || !shown) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const onButton = e.target instanceof HTMLElement && !!e.target.closest("button");
      switch (e.key) {
        case "ArrowRight":
        case "r":
        case "R":
          e.preventDefault();
          rollAgain();
          break;
        case "Enter":
        case " ":
          if (onButton) return; // let the focused button handle it
          e.preventDefault();
          openCurrent();
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, shown, rollAgain, openCurrent]);

  /* ---------- render ---------- */

  const stagger = (i: number): React.CSSProperties => ({
    animation: `sm-text-in 700ms ${EASE_OUT} ${160 + i * 90}ms both`,
  });

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[10000] bg-[#050507] data-[state=open]:animate-[sm-fade_300ms_ease-out]" />

        <Dialog.Content
          className="fixed inset-0 z-[10001] flex flex-col items-center justify-center overflow-hidden px-5 py-6 text-white outline-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <style>{`
            @keyframes sm-fade { from { opacity: 0 } to { opacity: 1 } }
            @keyframes sm-text-in {
              from { opacity: 0; transform: translateY(14px); filter: blur(4px) }
              to   { opacity: 1; transform: none; filter: blur(0) }
            }
            @keyframes sm-poster-in {
              from { opacity: 0; transform: translateY(46px) scale(0.8) rotate(-4deg); filter: blur(6px) }
              to   { opacity: 1; transform: none; filter: blur(0) }
            }
            @keyframes sm-dice-in {
              from { opacity: 0; transform: translateY(-50px) scale(0.7) }
              to   { opacity: 1; transform: none }
            }
            @keyframes sm-dice-out {
              from { opacity: 1; transform: scale(1) }
              to   { opacity: 0; transform: scale(0.5) translateY(10px) }
            }

            /* Rolling: constant-speed tumble (no stop/start) + a soft parabolic bounce */
            @keyframes sm-roll {
              from { transform: rotateX(0deg) rotateY(0deg) }
              to   { transform: rotateX(720deg) rotateY(720deg) }
            }
            @keyframes sm-bounce {
              0%   { transform: translateY(0);     animation-timing-function: cubic-bezier(0.22, 0.61, 0.36, 1) }
              50%  { transform: translateY(-64px); animation-timing-function: cubic-bezier(0.55, 0.06, 0.68, 0.19) }
              100% { transform: translateY(0) }
            }
            /* Landing: the tumble decelerates to a stop, then it hops twice and settles */
            @keyframes sm-land-rot {
              from { transform: rotateX(0deg) rotateY(0deg) }
              to   { transform: rotateX(360deg) rotateY(360deg) }
            }
            @keyframes sm-hop {
              0%   { transform: translateY(0);     animation-timing-function: cubic-bezier(0.22, 0.61, 0.36, 1) }
              30%  { transform: translateY(-40px); animation-timing-function: cubic-bezier(0.55, 0.06, 0.68, 0.19) }
              55%  { transform: translateY(0);     animation-timing-function: cubic-bezier(0.22, 0.61, 0.36, 1) }
              72%  { transform: translateY(-10px); animation-timing-function: cubic-bezier(0.55, 0.06, 0.68, 0.19) }
              88%  { transform: translateY(0) }
              100% { transform: translateY(0) }
            }
            @keyframes sm-glow-roll {
              0%, 100% { transform: scale(1);    opacity: 0.9 }
              50%      { transform: scale(0.55); opacity: 0.4 }
            }
            @keyframes sm-glow-land {
              0%   { transform: scale(1);    opacity: 0.9 }
              30%  { transform: scale(0.6);  opacity: 0.45 }
              55%  { transform: scale(1.05); opacity: 1 }
              72%  { transform: scale(0.88); opacity: 0.75 }
              88%, 100% { transform: scale(1); opacity: 0.9 }
            }
            @keyframes sm-dots {
              0%, 20% { opacity: 0.25 }
              50% { opacity: 1 }
              100% { opacity: 0.25 }
            }

            .sm-scene { width: 96px; height: 96px; perspective: 800px; }
            .sm-bounce, .sm-tilt, .sm-dice {
              width: 100%; height: 100%;
              transform-style: preserve-3d;
              -webkit-transform-style: preserve-3d;
            }
            .sm-tilt { transform: rotateX(-24deg) rotateY(-32deg); }
            .sm-dice { position: relative; }
            .sm-core {
              position: absolute; inset: 3px;
              border-radius: 12px;
              background: #dcdce2;
              backface-visibility: hidden;
              -webkit-backface-visibility: hidden;
            }

            .sm-bounce.rolling { animation: sm-bounce 1.2s linear infinite; }
            .sm-bounce.landing { animation: sm-hop 1.2s linear both; }
            .sm-dice.rolling   { animation: sm-roll 2.4s linear infinite; }
            .sm-dice.landing   { animation: sm-land-rot 1.2s cubic-bezier(0.33, 0.33, 0.2, 1) both; }

            .sm-face {
              position: absolute; inset: 0;
              display: grid;
              grid-template-columns: repeat(3, 1fr);
              grid-template-rows: repeat(3, 1fr);
              padding: 15px;
              border-radius: 14px;
              backface-visibility: hidden;
              -webkit-backface-visibility: hidden;
              background: linear-gradient(145deg, #ffffff 0%, #e9e9ee 100%);
              box-shadow: inset 0 0 0 1px rgba(0,0,0,0.06), inset 0 -8px 14px rgba(0,0,0,0.08);
            }
            .sm-pip {
              width: 15px; height: 15px; border-radius: 9999px;
              place-self: center;
              background: radial-gradient(circle at 35% 30%, #3a3a3a, #0c0c0c 70%);
            }
            .sm-glow {
              width: 120px; height: 18px; border-radius: 9999px;
              background: radial-gradient(closest-side, rgba(255,255,255,0.28), transparent);
            }
            .sm-glow.rolling { animation: sm-glow-roll 1.2s linear infinite; }
            .sm-glow.landing { animation: sm-glow-land 1.2s linear both; }

            @media (prefers-reduced-motion: reduce) {
              .sm-bounce, .sm-dice, .sm-glow { animation: none !important; }
              .sm-anim { animation-duration: 1ms !important; animation-delay: 0ms !important; }
            }
          `}</style>

          <Dialog.Title className="sr-only">Surprise me</Dialog.Title>
          <Dialog.Description className="sr-only">
            A personalised movie, show or anime pick. Press the Another one button to roll the dice
            again.
          </Dialog.Description>

          {/* Backdrop: flat, dark, no blur */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(110% 80% at 15% 0%, #0d0f1a 0%, #07080d 50%, #050507 100%)",
            }}
          />

          {/* Close control */}
          <div className="absolute right-5 top-5 z-10 sm:right-8">
            <Dialog.Close
              aria-label="Close Surprise me"
              className="grid h-10 w-10 place-items-center rounded-full text-white/85 transition duration-300 hover:text-white hover:brightness-110 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              style={MATTE}
            >
              <X size={18} />
            </Dialog.Close>
          </div>

          {/* Dice (loading + rolling + landing) */}
          {(phase === "rolling" || phase === "landing") && (
            <div
              key={`dice-${rolls}-${attempt}`}
              className="sm-anim relative flex flex-col items-center gap-6"
              role="status"
              aria-label="Rolling the dice"
              style={{
                animation:
                  phase === "landing"
                    ? `sm-dice-out 380ms ease-in 1.25s both`
                    : `sm-dice-in 600ms ${EASE_OUT} both`,
              }}
            >
              <div className="flex flex-col items-center gap-3 pt-[72px]">
                <Dice phase={phase} onRollEnd={goLanding} />
                <div className={`sm-glow ${phase}`} />
              </div>
              <span className="flex items-center gap-0.5 text-sm font-medium text-white/60">
                {phase === "rolling" ? "Rolling the dice" : "Your pick is in"}
                {[0, 1, 2].map((d) => (
                  <span
                    key={d}
                    className="sm-anim"
                    style={{ animation: `sm-dots 1.2s ${d * 0.18}s ease-in-out infinite` }}
                  >
                    .
                  </span>
                ))}
              </span>
            </div>
          )}

          {/* Error */}
          {phase === "error" && (
            <div className="flex max-w-sm flex-col items-center gap-5 text-center" role="alert">
              <p className="text-lg font-medium leading-snug text-white/85">{error}</p>
              <button
                type="button"
                onClick={() => setAttempt((a) => a + 1)}
                className="inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-bold text-white transition duration-300 hover:brightness-110 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:h-11 sm:text-[15px]"
                style={MATTE}
              >
                <RotateCw size={16} />
                Try again
              </button>
            </div>
          )}

          {/* Reveal */}
          {shown && current && meta && (
            <div
              key={`${current.type}:${current.id}:${rolls}`}
              className="relative flex w-full max-w-[1000px] flex-col items-center gap-6 md:flex-row md:gap-12"
            >
              {/* Poster */}
              <div
                className="sm-anim aspect-[2/3] h-[min(38dvh,340px)] shrink-0 overflow-hidden rounded-[22px] bg-[#101014] md:h-[min(62dvh,500px)]"
                style={{
                  animation: `sm-poster-in 900ms ${EASE_OUT} both`,
                  boxShadow: "0 40px 90px -24px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.08)",
                }}
              >
                <img
                  src={current.poster}
                  alt={`${current.title} poster`}
                  draggable={false}
                  className="h-full w-full object-cover"
                />
              </div>

              {/* Info */}
              <div
                className="flex min-w-0 flex-1 flex-col items-center gap-4 text-center md:items-start md:text-left"
                aria-live="polite"
              >
                <h3
                  className="sm-anim text-balance text-[clamp(2.4rem,7vw,4.6rem)] font-black leading-[1.02] tracking-tight"
                  style={{
                    ...stagger(0),
                    background: "linear-gradient(180deg, #ffffff 10%, #b9bfcc 100%)",
                    WebkitBackgroundClip: "text",
                    backgroundClip: "text",
                    color: "transparent",
                  }}
                >
                  {current.title}
                </h3>

                <div
                  className="sm-anim flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[15px] font-bold text-white/80 md:justify-start"
                  style={stagger(1)}
                >
                  {meta.rating != null && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Star size={14} fill="currentColor" aria-hidden="true" />
                      {meta.rating.toFixed(1)}
                    </span>
                  )}
                  {meta.rating != null && current.year && (
                    <span aria-hidden="true" className="text-white/35">
                      ·
                    </span>
                  )}
                  {current.year && <span className="tabular-nums">{current.year}</span>}
                  <span aria-hidden="true" className="text-white/35">
                    ·
                  </span>
                  <span
                    className="rounded-md px-2 py-0.5 text-[12px] font-extrabold tracking-wider text-white/85"
                    style={{ background: "#2c2c2e" }}
                  >
                    {typeLabel(current.type)}
                  </span>
                </div>

                <div className="sm-anim flex max-w-[34rem] flex-col gap-2" style={stagger(2)}>
                  <p className="text-[15px] font-semibold text-white/90">
                    {user?.isGuest ? "A pick for your next movie night" : "Based on what you watch"}
                    {match != null && (
                      <span className="font-bold" style={{ color: "#f0343f" }}>
                        {" "}
                        · {match}% match
                      </span>
                    )}
                  </p>
                  {meta.overview && (
                    <p className="line-clamp-3 text-[15px] leading-relaxed text-white/60">
                      {meta.overview}
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div
                  className="sm-anim mt-1 flex flex-wrap items-center justify-center gap-3 md:justify-start"
                  style={stagger(3)}
                >
                  <button
                    type="button"
                    onClick={openCurrent}
                    className="group inline-flex h-10 items-center gap-2 rounded-full pl-4 pr-5 text-sm font-bold text-white transition duration-300 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black sm:h-11 sm:pl-5 sm:pr-6 sm:text-[15px]"
                    style={MATTE_RED}
                  >
                    <Play
                      size={16}
                      fill="currentColor"
                      className="transition-transform duration-300 group-hover:scale-110"
                    />
                    I wanna try this
                  </button>

                  {n > 1 && (
                    <button
                      type="button"
                      onClick={rollAgain}
                      className="group inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-bold text-white transition duration-300 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:h-11 sm:px-5 sm:text-[15px]"
                      style={MATTE}
                    >
                      <Dice5
                        size={16}
                        aria-hidden="true"
                        className="transition-transform duration-500 group-hover:rotate-[180deg]"
                      />
                      Another one
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    className="h-10 rounded-full px-5 text-sm font-bold text-white transition duration-300 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:h-11 sm:px-6 sm:text-[15px]"
                    style={MATTE}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
