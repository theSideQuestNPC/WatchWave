import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type CardStyle = "auto" | "horizontal" | "vertical";
export type ResolvedCardStyle = Exclude<CardStyle, "auto">;

const KEY = "pf_card_style";
/** Slots the setting lived in before storage refactors — read as fallbacks so
    an already-picked style survives the move instead of resetting. */
const LEGACY_KEYS = ["ww_card_style", "card_style"];

function readStoredStyle(): CardStyle {
  for (const key of [KEY, ...LEGACY_KEYS]) {
    try {
      const stored = window.localStorage.getItem(key);
      if (stored === "auto" || stored === "horizontal" || stored === "vertical") return stored;
    } catch {
      /* private mode or blocked storage */
    }
  }
  return "auto";
}

interface CardStyleContextValue {
  /** Effective layout consumed by card/list components. */
  cardStyle: ResolvedCardStyle;
  /** Device-local user choice shown in settings. */
  preference: CardStyle;
  setCardStyle: (style: CardStyle) => void;
}

const CardStyleContext = createContext<CardStyleContextValue | null>(null);

export function CardStyleProvider({ children }: { children: ReactNode }) {
  // Start from the same values the server rendered and read the device's
  // choice after hydration, so server-painted placeholders never keep a shape
  // that differs from the cards that replace them.
  const [preference, setPreference] = useState<CardStyle>("horizontal");
  const [phoneWidth, setPhoneWidth] = useState(false);

  useEffect(() => {
    setPreference(readStoredStyle());
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setPhoneWidth(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const cardStyle: ResolvedCardStyle =
    preference === "auto" ? (phoneWidth ? "vertical" : "horizontal") : preference;

  const setCardStyle = (style: CardStyle) => {
    setPreference(style);
    try {
      window.localStorage.setItem(KEY, style);
    } catch {
      /* private mode or blocked storage */
    }
  };

  return (
    <CardStyleContext.Provider value={{ cardStyle, preference, setCardStyle }}>
      {children}
    </CardStyleContext.Provider>
  );
}

export function useCardStyle() {
  const context = useContext(CardStyleContext);
  if (!context) throw new Error("useCardStyle must be used inside <CardStyleProvider>");
  return context;
}
