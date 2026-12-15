import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowLeft,
  Check,
  Dice5,
  Film,
  Heart,
  Play,
  RotateCw,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { api, type MediaItem } from "@/lib/api";
import { useTitleModalActions } from "@/lib/titleModalContext";
import { getMatchPercentile } from "@/lib/recommendationEngine";
import { useAuth } from "@/lib/authContext";
import { getAllTitleStates } from "@/lib/titleState";
import {
  EPISODE_RANGES,
  RATING_CHOICES,
  RELEASE_CHOICES,
  SURPRISE_AUDIENCES,
  SURPRISE_AVOIDS,
  SURPRISE_GENRES,
  SURPRISE_MOODS,
  getSurpriseRecommendations,
  titleKey,
  type SurprisePreferences,
} from "@/lib/surpriseMeRecommendations";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type Phase = "rolling" | "landing" | "shown" | "error";
type View = "start" | "quick" | "questions" | "results";
type ResultsState = "loading" | "shown" | "empty" | "error";

/* ---------- helpers ---------- */

const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const LOAD_ERROR = "We couldn't load any titles. Check your connection and try again.";

// Dice timing (ms). One full roll = 2400, landing = 1200, then the dice fades out.
const ROLL_FALLBACK_MS = 3300;
const REVEAL_AFTER_LAND_MS = 1700;

/** Flat button surfaces used by the existing Surprise Me result. */
const MATTE: React.CSSProperties = {
  background: "#26262b",
};
const MATTE_RED: React.CSSProperties = {
  background: "#E50914",
};

const INITIAL_PREFERENCES: SurprisePreferences = {
  type: null,
  genres: [],
  moods: [],
  audience: null,
  episodes: null,
  rating: null,
  release: null,
  avoids: [],
};

function ChoiceChip({
  children,
  selected,
  onClick,
  disabled = false,
}: {
  children: React.ReactNode;
  selected: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 rounded-full px-5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40 ${
        selected ? "bg-white text-[#111114]" : "bg-[#26262b] text-white"
      }`}
    >
      {children}
    </button>
  );
}

type ChoiceArtwork = {
  color: string;
  image: string;
};

const TMDB_BACKDROP_BASE = "https://image.tmdb.org/t/p/w300";
const tmdbBackdrop = (path: string) => `${TMDB_BACKDROP_BASE}${path}`;
const unsplashPhoto = (id: string) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=640&q=80`;

const GENRE_ART: Record<(typeof SURPRISE_GENRES)[number], ChoiceArtwork> = {
  Action: { color: "#db3a2f", image: tmdbBackdrop("/9FE5eD92WfVCiivM9Pq9GVSrlWk.jpg") },
  Adventure: { color: "#248b79", image: tmdbBackdrop("/o7LzVmlOSYc3EspyVMC9bsTTARc.jpg") },
  Animation: { color: "#d69a19", image: tmdbBackdrop("/dyJvKsNs2KP8qQnAXbRwDjblViy.jpg") },
  Comedy: { color: "#dd821e", image: tmdbBackdrop("/iuRVt8tFiXDPGgzavhuSa3QHRxD.jpg") },
  Crime: { color: "#345682", image: tmdbBackdrop("/tSPT36ZKlP2WVHJLM4cQPLSzv3b.jpg") },
  Documentary: { color: "#3b8c81", image: tmdbBackdrop("/qmRUwosX4BsCj6QanpBYScLl3Sp.jpg") },
  Drama: { color: "#307b7f", image: tmdbBackdrop("/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg") },
  Family: { color: "#d4962f", image: tmdbBackdrop("/eCynaAOgYYiw5yN5lBwz3IxqvaW.jpg") },
  Fantasy: { color: "#8352a0", image: tmdbBackdrop("/2u7zbn8EudG6kLlBzUYqP8RyFU4.jpg") },
  History: { color: "#7d6136", image: tmdbBackdrop("/lgBZlJ1LHQel5nneNQMoesmvc7l.jpg") },
  Horror: { color: "#7b1f2c", image: tmdbBackdrop("/gJbTXKNTL6O7r7PzF6ZRkJGBlPp.jpg") },
  Kids: { color: "#378f87", image: tmdbBackdrop("/eCynaAOgYYiw5yN5lBwz3IxqvaW.jpg") },
  Reality: { color: "#436b7f", image: tmdbBackdrop("/qmRUwosX4BsCj6QanpBYScLl3Sp.jpg") },
  Soap: { color: "#9b5273", image: tmdbBackdrop("/iuRVt8tFiXDPGgzavhuSa3QHRxD.jpg") },
  "Talk Show": { color: "#79598f", image: tmdbBackdrop("/iuRVt8tFiXDPGgzavhuSa3QHRxD.jpg") },
  "TV Movie": { color: "#596d9c", image: tmdbBackdrop("/vgnoBSVzWAV9sNQUORaDGvDp7wx.jpg") },
  "War & Politics": { color: "#645e48", image: tmdbBackdrop("/bdD39MpSVhKjxarTxLSfX6baoMP.jpg") },
  "Martial Arts": { color: "#a83f37", image: tmdbBackdrop("/9FE5eD92WfVCiivM9Pq9GVSrlWk.jpg") },
  Heist: { color: "#45546f", image: tmdbBackdrop("/tSPT36ZKlP2WVHJLM4cQPLSzv3b.jpg") },
  Spy: { color: "#34455f", image: tmdbBackdrop("/iWak7wT0j6ycCc8lKr4NBz9c7n5.jpg") },
  Disaster: { color: "#496078", image: tmdbBackdrop("/o7LzVmlOSYc3EspyVMC9bsTTARc.jpg") },
  Biography: { color: "#806745", image: tmdbBackdrop("/lgBZlJ1LHQel5nneNQMoesmvc7l.jpg") },
  "Coming of Age": { color: "#438084", image: tmdbBackdrop("/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg") },
  Survival: { color: "#47715d", image: tmdbBackdrop("/qmRUwosX4BsCj6QanpBYScLl3Sp.jpg") },
  "Time Travel": { color: "#3d6593", image: tmdbBackdrop("/vgnoBSVzWAV9sNQUORaDGvDp7wx.jpg") },
  Dystopian: { color: "#48556e", image: tmdbBackdrop("/85g84VtSf9tu1A9JqqruXEHspb7.jpg") },
  Paranormal: { color: "#61415f", image: tmdbBackdrop("/gJbTXKNTL6O7r7PzF6ZRkJGBlPp.jpg") },
  Mythology: { color: "#765591", image: tmdbBackdrop("/2u7zbn8EudG6kLlBzUYqP8RyFU4.jpg") },
  "Stand-Up Comedy": { color: "#b86b2e", image: tmdbBackdrop("/iuRVt8tFiXDPGgzavhuSa3QHRxD.jpg") },
  Music: { color: "#db1587", image: tmdbBackdrop("/mLyW3UTgi2lsMdtueYODcfAB9Ku.jpg") },
  Mystery: { color: "#613d80", image: tmdbBackdrop("/85g84VtSf9tu1A9JqqruXEHspb7.jpg") },
  Romance: { color: "#cc607f", image: tmdbBackdrop("/xnHVX37XZEp33hhCbYlQFq7ux1J.jpg") },
  "Sci-Fi": { color: "#265b99", image: tmdbBackdrop("/vgnoBSVzWAV9sNQUORaDGvDp7wx.jpg") },
  Sports: { color: "#27815c", image: tmdbBackdrop("/bacOuUnRBoAO1NjMfsAGX2EKRrS.jpg") },
  Superhero: { color: "#2f56ae", image: tmdbBackdrop("/fn4n6uOYcB6Uh89nbNPoU2w80RV.jpg") },
  Thriller: { color: "#34455f", image: tmdbBackdrop("/iWak7wT0j6ycCc8lKr4NBz9c7n5.jpg") },
  War: { color: "#58523c", image: tmdbBackdrop("/bdD39MpSVhKjxarTxLSfX6baoMP.jpg") },
  Western: { color: "#a46731", image: tmdbBackdrop("/uVOw766bNqwSXSsTQLX0lekZ7Bu.jpg") },
};

const MOOD_ART: Record<(typeof SURPRISE_MOODS)[number], ChoiceArtwork> = {
  Fun: { color: "#ef9832", image: unsplashPhoto("1768244016470-271b210a8407") },
  "Laugh out loud": { color: "#df7c16", image: unsplashPhoto("1519671282429-b44660ead0a7") },
  "Feel-good": { color: "#ef9c30", image: unsplashPhoto("1770871821382-60ea99b0a941") },
  Cozy: { color: "#b98f52", image: unsplashPhoto("1632927126546-e3e051a0ba6e") },
  "Family night": { color: "#cd8d2b", image: unsplashPhoto("1642056446459-1f10774273f2") },
  "Night with friends": { color: "#a62177", image: unsplashPhoto("1459749411175-04bf5292ceea") },
  "Date night": { color: "#cd567f", image: unsplashPhoto("1541679368093-5c967ac6de11") },
  Relaxing: { color: "#247e86", image: unsplashPhoto("1507525428034-b723cf961d3e") },
  Hyped: { color: "#dd3a2e", image: unsplashPhoto("1495837174058-628aafc7d610") },
  "Edge of seat": { color: "#35415b", image: unsplashPhoto("1506606401543-2e73709cebb4") },
  Intense: { color: "#64313a", image: unsplashPhoto("1478760329108-5c3ed9d495a0") },
  Dark: { color: "#452535", image: unsplashPhoto("1628498188904-036f5e25e93e") },
  "Mind-bending": { color: "#3c4c9d", image: unsplashPhoto("1500964757637-c85e8a162699") },
  Emotional: { color: "#7d5278", image: unsplashPhoto("1503803548695-c2a7b4a5b875") },
  Nostalgic: { color: "#986d39", image: unsplashPhoto("1495121553079-4c61bcce1894") },
  Inspiring: { color: "#338068", image: unsplashPhoto("1494548162494-384bba4ab999") },
};

function ImageChoiceCard({
  label,
  artwork,
  selected,
  disabled = false,
  onClick,
}: {
  label: string;
  artwork: ChoiceArtwork;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      style={{ backgroundColor: artwork.color }}
      className="relative aspect-[1.65/1] min-w-0 overflow-hidden rounded-xl border-0 text-left text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#55555b] disabled:cursor-not-allowed disabled:opacity-40"
    >
      <img
        src={artwork.image}
        alt=""
        loading="lazy"
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover"
        style={{
          maskImage: "linear-gradient(110deg, transparent 0%, transparent 38%, black 76%)",
          WebkitMaskImage: "linear-gradient(110deg, transparent 0%, transparent 38%, black 76%)",
        }}
      />
      <span className="absolute left-3 right-[48%] top-3 text-sm font-bold leading-tight sm:text-lg">
        {label}
      </span>
      {selected && (
        <span className="absolute bottom-3 left-3 grid h-5 w-5 place-items-center rounded-full bg-[#111114]/75 text-white">
          <Check aria-hidden="true" size={13} strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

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
  const [view, setView] = useState<View>("start");
  const [step, setStep] = useState(1);
  const [preferences, setPreferences] = useState<SurprisePreferences>(INITIAL_PREFERENCES);
  const [recommendations, setRecommendations] = useState<MediaItem[]>([]);
  const [resultsState, setResultsState] = useState<ResultsState>("loading");
  const [recommendationError, setRecommendationError] = useState("");

  const landRequested = useRef(false);
  const fallbackTimer = useRef<number | undefined>(undefined);
  const seen = useRef<Set<number>>(new Set());
  const seenPickKeys = useRef<Set<string>>(new Set());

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

  /* ----- reset each time the dialog opens ----- */
  useEffect(() => {
    if (!open) return;
    window.clearTimeout(fallbackTimer.current);
    landRequested.current = false;
    seen.current = new Set();
    seenPickKeys.current = new Set();
    setItems([]);
    setIndex(0);
    setError("");
    setAttempt(0);
    setRolls(0);
    setPhase("rolling");
    setView("start");
    setStep(1);
    setPreferences(INITIAL_PREFERENCES);
    setRecommendations([]);
    setResultsState("loading");
    setRecommendationError("");
  }, [open]);

  /* ----- quick match-score pick ----- */
  useEffect(() => {
    if (!open || view !== "quick") return;
    let active = true;
    window.clearTimeout(fallbackTimer.current);
    landRequested.current = false;
    seen.current = new Set();
    setItems([]);
    setIndex(0);
    setError("");
    setRolls(0);
    setPhase("rolling");

    void Promise.allSettled([
      api.trending("week"),
      api.popularMovies(1),
      api.popularTv(1),
      api.popularAnime(1),
    ])
      .then((results) => {
        if (!active) return;
        const catalog = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
        const watched = new Set(
          getAllTitleStates()
            .filter((state) => state.watchStatus === "watched")
            .map((state) => `${state.type}:${state.id}`),
        );
        const unique = Array.from(
          new Map(catalog.map((item) => [`${item.type}:${item.id}`, item])).values(),
        ).filter((item) => item.poster && !watched.has(titleKey(item)));

        // Keep a ranked pool for the existing "Another one" result action.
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
  }, [open, view, attempt, requestLand, user?.isGuest]);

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
  const shown = view === "quick" && phase === "shown" && !!current;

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

  const startQuickPick = useCallback(() => {
    setView("quick");
    setAttempt((value) => value + 1);
  }, []);

  const generateRecommendations = useCallback(
    async (
      excludedKeys: ReadonlySet<string>,
      selectedPreferences: SurprisePreferences = preferences,
    ) => {
      setView("results");
      setResultsState("loading");
      setRecommendationError("");
      try {
        const picks = await getSurpriseRecommendations(selectedPreferences, excludedKeys);
        setRecommendations(picks);
        if (picks.length === 0) {
          setResultsState("empty");
          return;
        }
        for (const item of picks) seenPickKeys.current.add(titleKey(item));
        setResultsState("shown");
      } catch (cause) {
        setRecommendationError(
          cause instanceof Error ? cause.message : "We couldn't load recommendations.",
        );
        setResultsState("error");
      }
    },
    [preferences],
  );

  const nextStep = useCallback(() => {
    if (step === 4 && preferences.type === "movie") {
      setStep(6);
      return;
    }
    setStep((currentStep) => Math.min(7, currentStep + 1));
  }, [preferences.type, step]);

  const previousStep = useCallback(() => {
    if (step === 1) {
      setView("start");
      return;
    }
    if (step === 6 && preferences.type === "movie") {
      setStep(4);
      return;
    }
    setStep((currentStep) => Math.max(1, currentStep - 1));
  }, [preferences.type, step]);

  const togglePreference = useCallback(
    (key: "genres" | "moods" | "avoids", value: string, limit?: number) => {
      setPreferences((currentPreferences) => {
        const values = currentPreferences[key];
        if (values.includes(value)) {
          return {
            ...currentPreferences,
            [key]: values.filter((item) => item !== value),
          };
        }
        if (limit && values.length >= limit) return currentPreferences;
        return { ...currentPreferences, [key]: [...values, value] };
      });
    },
    [],
  );

  /* ----- keyboard (TV D-pad friendly) ----- */
  useEffect(() => {
    if (!open || view !== "quick" || !shown) return;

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
  }, [open, view, shown, rollAgain, openCurrent]);

  /* ---------- render ---------- */

  const stagger = (i: number): React.CSSProperties => ({
    animation: `sm-text-in 700ms ${EASE_OUT} ${160 + i * 90}ms both`,
  });
  const requiredAnswered =
    step === 1
      ? preferences.type !== null
      : step === 2
        ? preferences.genres.length > 0
        : step === 3
          ? preferences.moods.length > 0
          : step === 4
            ? preferences.audience !== null
            : true;
  const stepTitle: Record<number, string> = {
    1: "What do you want to watch?",
    2: "Pick your genres",
    3: "Choose your mood",
    4: "Who's watching?",
    5: "How many episodes?",
    6: "Rating and release period",
    7: "Anything to avoid?",
  };
  const continueButton = (label: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-12 rounded-full bg-[#E50914] px-7 text-sm font-bold text-white transition-colors hover:bg-[#f21b27] focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      {label}
    </button>
  );
  const skipButton = (onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="h-12 rounded-full bg-[#26262b] px-7 text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      Skip
    </button>
  );
  const beginOwnFlow = () => {
    setView("questions");
    setStep(1);
  };
  const finishPreferences = () => void generateRecommendations(new Set());
  const skipStep = () => {
    if (step === 5) {
      setPreferences((currentPreferences) => ({ ...currentPreferences, episodes: null }));
      nextStep();
    } else if (step === 6) {
      setPreferences((currentPreferences) => ({
        ...currentPreferences,
        rating: null,
        release: null,
      }));
      nextStep();
    } else if (step === 7) {
      const skippedPreferences = { ...preferences, avoids: [] };
      setPreferences(skippedPreferences);
      void generateRecommendations(new Set(), skippedPreferences);
    }
  };
  const continueStep = () => {
    if (
      (step === 5 && preferences.episodes === null) ||
      (step === 6 && preferences.rating === null && preferences.release === null)
    ) {
      skipStep();
      return;
    }
    if (step === 7) {
      if (preferences.avoids.length === 0) {
        skipStep();
        return;
      }
      finishPreferences();
      return;
    }
    nextStep();
  };
  const retryRecommendations = () => void generateRecommendations(new Set(seenPickKeys.current));
  const selectTitle = (item: MediaItem) => {
    openTitle(item.type, item.id, undefined, false, false, undefined, item);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[10000] bg-black/70 data-[state=open]:animate-[sm-fade_300ms_ease-out]" />

        <Dialog.Content
          className={`fixed inset-0 z-[10001] flex flex-col overflow-hidden text-white outline-none lg:inset-y-[4vh] lg:left-1/2 lg:right-auto lg:w-[94vw] lg:max-w-[1280px] lg:-translate-x-1/2 lg:rounded-2xl ${
            view === "quick"
              ? "items-center justify-center px-5 py-6"
              : "items-stretch bg-[#050507]"
          }`}
          onEscapeKeyDown={(event) => {
            if (view !== "questions") return;
            event.preventDefault();
            previousStep();
          }}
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
              background: #f0f0f0;
            }
            .sm-pip {
              width: 15px; height: 15px; border-radius: 9999px;
              place-self: center;
              background: #111114;
            }

            @media (prefers-reduced-motion: reduce) {
              .sm-bounce, .sm-dice { animation: none !important; }
              .sm-anim { animation-duration: 1ms !important; animation-delay: 0ms !important; }
            }
          `}</style>

          <Dialog.Title className="sr-only">Surprise me</Dialog.Title>
          <Dialog.Description className="sr-only">
            A personalised movie, show or anime pick. Press the Another one button to roll the dice
            again.
          </Dialog.Description>

          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[#050507]" />

          <div className="absolute right-5 top-5 z-10 sm:right-8">
            <Dialog.Close
              aria-label="Close Surprise me"
              className="grid h-10 w-10 place-items-center rounded-full border-0 text-white/85 shadow-none transition duration-300 hover:text-white hover:brightness-110 active:scale-95 focus:outline-none focus-visible:ring-0"
              style={{ ...MATTE, border: "none", boxShadow: "none" }}
            >
              <X size={18} />
            </Dialog.Close>
          </div>

          {view === "start" && (
            <main className="relative flex h-full w-full flex-col items-start justify-center gap-5 px-5 text-left sm:px-8">
              <div className="w-full max-w-4xl">
                <h1 className="font-sans text-[clamp(2.5rem,8vw,5rem)] font-black tracking-tight">
                  Surprise Me
                </h1>
                <p className="mt-1 text-sm text-white/70">
                  Movies, anime and TV shows picked for your mood.
                </p>
              </div>
              <div className="grid w-full max-w-4xl grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={beginOwnFlow}
                  className="relative flex min-h-[124px] flex-col items-start justify-between overflow-hidden rounded-2xl bg-white p-5 text-left text-[#111114] focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute right-5 top-1/2 h-28 w-36 -translate-y-1/2"
                  >
                    <span className="absolute left-0 top-3 grid h-24 w-14 -rotate-[18deg] place-items-center rounded-xl border border-white/20 bg-[#E50914] text-white">
                      <Film size={26} strokeWidth={1.7} />
                    </span>
                    <span className="absolute left-20 top-3 grid h-24 w-14 rotate-[18deg] place-items-center rounded-xl border border-white/20 bg-[#E50914] text-white">
                      <Sparkles size={26} strokeWidth={1.7} />
                    </span>
                    <span className="absolute left-10 top-0 grid h-28 w-16 -rotate-[2deg] place-items-center rounded-xl border border-white/20 bg-[#E50914] text-white">
                      <Heart size={28} strokeWidth={1.7} />
                    </span>
                  </div>
                  <span className="relative z-10 max-w-[48%] text-xl font-bold">
                    I'll pick my own
                  </span>
                  <span className="relative z-10 max-w-[48%] text-xs leading-relaxed">
                    Answer a few quick questions. Skip any you want. Get 10 matches.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={startQuickPick}
                  className="relative flex min-h-[124px] flex-col items-start justify-between overflow-hidden rounded-2xl bg-[#E50914] p-5 text-left text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <img
                    alt=""
                    aria-hidden="true"
                    src="/assets/icon-128.png"
                    className="pointer-events-none absolute right-3 top-1/2 h-36 w-36 -translate-y-1/2 object-contain brightness-0 invert"
                  />
                  <span className="relative z-10 max-w-[48%] text-xl font-bold">
                    Let watchwave decide based on your match score
                  </span>
                  <span className="relative z-10 max-w-[48%] text-xs leading-relaxed">
                    One pick, no questions. Based on what you watch.
                  </span>
                </button>
              </div>
            </main>
          )}

          {view === "questions" && (
            <div className="relative flex h-full w-full flex-col px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-[76px] sm:px-8">
              <header className="absolute left-5 right-20 top-5 flex min-w-0 items-center gap-4 sm:left-8 sm:right-24">
                <button
                  type="button"
                  onClick={previousStep}
                  aria-label="Go back"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#26262b] text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex min-w-0 flex-1 gap-1" aria-hidden="true">
                    {Array.from({ length: 7 }, (_, index) => (
                      <span
                        key={index}
                        className={`h-1.5 flex-1 rounded-full ${
                          index + 1 <= step ? "bg-white" : "bg-[#26262b]"
                        }`}
                      />
                    ))}
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-white/75">
                    Step {step} of 7
                  </span>
                </div>
              </header>

              <main className="flex min-h-0 flex-1 flex-col overflow-y-auto py-3">
                <div className="my-auto mx-auto w-full max-w-7xl">
                  <h1 className="mb-7 text-balance font-sans text-[clamp(2rem,6vw,3.5rem)] font-black leading-tight tracking-tight">
                    {stepTitle[step]}
                  </h1>
                  {step === 1 && (
                    <div className="flex flex-wrap gap-3">
                      {(
                        [
                          ["movie", "Movie"],
                          ["tv", "TV Show"],
                          ["anime", "Anime"],
                          ["any", "Let the gods decide"],
                        ] as const
                      ).map(([value, label]) => (
                        <ChoiceChip
                          key={value}
                          selected={preferences.type === value}
                          onClick={() =>
                            setPreferences((currentPreferences) => ({
                              ...currentPreferences,
                              type: value,
                              episodes: value === "movie" ? null : currentPreferences.episodes,
                            }))
                          }
                        >
                          {label}
                        </ChoiceChip>
                      ))}
                    </div>
                  )}
                  {step === 2 && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                      {SURPRISE_GENRES.map((genre) => (
                        <ImageChoiceCard
                          key={genre}
                          label={genre}
                          artwork={GENRE_ART[genre]}
                          selected={preferences.genres.includes(genre)}
                          onClick={() => togglePreference("genres", genre)}
                        />
                      ))}
                    </div>
                  )}
                  {step === 3 && (
                    <>
                      <p className="mb-4 text-sm text-white/65">Choose one or two.</p>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                        {SURPRISE_MOODS.map((mood) => (
                          <ImageChoiceCard
                            key={mood}
                            label={mood}
                            artwork={MOOD_ART[mood]}
                            selected={preferences.moods.includes(mood)}
                            disabled={
                              preferences.moods.length >= 2 && !preferences.moods.includes(mood)
                            }
                            onClick={() => togglePreference("moods", mood, 2)}
                          />
                        ))}
                      </div>
                    </>
                  )}
                  {step === 4 && (
                    <div className="flex flex-wrap gap-3">
                      {SURPRISE_AUDIENCES.map(({ value, label }) => (
                        <ChoiceChip
                          key={value}
                          selected={preferences.audience === value}
                          onClick={() =>
                            setPreferences((currentPreferences) => ({
                              ...currentPreferences,
                              audience: currentPreferences.audience === value ? null : value,
                            }))
                          }
                        >
                          {label}
                        </ChoiceChip>
                      ))}
                    </div>
                  )}
                  {step === 5 && (
                    <div className="flex flex-wrap gap-2.5">
                      {EPISODE_RANGES.map(({ value, label }) => (
                        <ChoiceChip
                          key={value}
                          selected={preferences.episodes === value}
                          onClick={() =>
                            setPreferences((currentPreferences) => ({
                              ...currentPreferences,
                              episodes: currentPreferences.episodes === value ? null : value,
                            }))
                          }
                        >
                          {label}
                        </ChoiceChip>
                      ))}
                    </div>
                  )}
                  {step === 6 && (
                    <div className="flex flex-col gap-7">
                      <section>
                        <h2 className="mb-3 text-lg font-bold">Rating</h2>
                        <div className="flex flex-wrap gap-2.5">
                          <ChoiceChip
                            selected={preferences.rating === null}
                            onClick={() =>
                              setPreferences((currentPreferences) => ({
                                ...currentPreferences,
                                rating: null,
                              }))
                            }
                          >
                            Any rating
                          </ChoiceChip>
                          {RATING_CHOICES.map(({ value, label }) => (
                            <ChoiceChip
                              key={value}
                              selected={preferences.rating === value}
                              onClick={() =>
                                setPreferences((currentPreferences) => ({
                                  ...currentPreferences,
                                  rating: currentPreferences.rating === value ? null : value,
                                }))
                              }
                            >
                              {label}
                            </ChoiceChip>
                          ))}
                        </div>
                      </section>
                      <section>
                        <h2 className="mb-3 text-lg font-bold">Release period</h2>
                        <div className="flex flex-wrap gap-2.5">
                          <ChoiceChip
                            selected={preferences.release === null}
                            onClick={() =>
                              setPreferences((currentPreferences) => ({
                                ...currentPreferences,
                                release: null,
                              }))
                            }
                          >
                            Any
                          </ChoiceChip>
                          {RELEASE_CHOICES.map(({ value, label }) => (
                            <ChoiceChip
                              key={value}
                              selected={preferences.release === value}
                              onClick={() =>
                                setPreferences((currentPreferences) => ({
                                  ...currentPreferences,
                                  release: currentPreferences.release === value ? null : value,
                                }))
                              }
                            >
                              {label}
                            </ChoiceChip>
                          ))}
                        </div>
                      </section>
                    </div>
                  )}
                  {step === 7 && (
                    <div className="flex flex-wrap gap-2.5">
                      {SURPRISE_AVOIDS.map((avoid) => (
                        <ChoiceChip
                          key={avoid}
                          selected={preferences.avoids.includes(avoid)}
                          onClick={() => togglePreference("avoids", avoid)}
                        >
                          {avoid}
                        </ChoiceChip>
                      ))}
                    </div>
                  )}
                </div>
              </main>

              <footer className="flex shrink-0 items-center justify-end gap-3 pt-4">
                {step >= 5 && skipButton(skipStep)}
                {continueButton(
                  step === 7 ? "Show me 10 picks" : "Next",
                  continueStep,
                  !requiredAnswered,
                )}
              </footer>
            </div>
          )}

          {view === "results" && (
            <div className="relative flex h-full w-full flex-col px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-16 sm:px-8 sm:pt-20">
              <header className="mx-auto mb-4 w-full max-w-6xl shrink-0">
                <h1 className="font-sans text-3xl font-black tracking-tight sm:text-4xl">
                  Your 10 picks
                </h1>
                <p className="mt-1 text-sm text-white/65">Chosen to match what you picked.</p>
              </header>

              <main className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-6xl">
                  {resultsState === "loading" && (
                    <div
                      className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5"
                      role="status"
                      aria-label="Finding recommendations"
                    >
                      {Array.from({ length: 10 }, (_, index) => (
                        <div key={index} className="animate-pulse">
                          <div className="aspect-[2/3] rounded-2xl bg-[#26262b]" />
                          <div className="mt-2 h-4 rounded-full bg-[#26262b]" />
                        </div>
                      ))}
                    </div>
                  )}
                  {resultsState === "empty" && (
                    <p className="py-16 text-center text-lg font-semibold text-white/80">
                      Nothing matched. Try skipping a step.
                    </p>
                  )}
                  {resultsState === "error" && (
                    <div className="py-12 text-center" role="alert">
                      <p className="font-semibold text-white/85">{recommendationError}</p>
                      <button
                        type="button"
                        onClick={retryRecommendations}
                        className="mt-4 rounded-full bg-[#26262b] px-6 py-3 text-sm font-bold"
                      >
                        Try again
                      </button>
                    </div>
                  )}
                  {resultsState === "shown" && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
                      {recommendations.map((item) => (
                        <button
                          type="button"
                          key={titleKey(item)}
                          onClick={() => selectTitle(item)}
                          className="min-w-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                          aria-label={`Open ${item.title}`}
                        >
                          <img
                            src={item.poster}
                            alt={`${item.title} poster`}
                            loading="lazy"
                            className="aspect-[2/3] w-full rounded-2xl bg-[#26262b] object-cover"
                          />
                          <span className="mt-2 block truncate text-sm font-semibold">
                            {item.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </main>

              <footer className="mx-auto mt-4 flex w-full max-w-6xl shrink-0 items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setView("questions");
                    setStep(7);
                  }}
                  className="h-12 rounded-full bg-[#26262b] px-7 text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Back
                </button>
                {continueButton("Reshuffle", retryRecommendations, resultsState === "loading")}
              </footer>
            </div>
          )}

          {view === "quick" && (
            <>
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
                      style={stagger(0)}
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
                        {user?.isGuest
                          ? "A pick for your next movie night"
                          : "Based on what you watch"}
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
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
