import { createContext, useContext, useEffect, useLayoutEffect, useRef } from "react";

export const DEFAULT_AMBIENT = "#141414";
export const DEFAULT_CHROME_AMBIENT = "#54272b";
export const AmbientColorContext = createContext(DEFAULT_AMBIENT);
export interface ContinuousAmbientController {
  set(owner: symbol, theme: string): void;
  release(owner: symbol): void;
}
export const ContinuousAmbientContext = createContext<ContinuousAmbientController | null>(null);
export const ContinuousAmbientActiveContext = createContext(true);

export function createContinuousAmbientController(setTheme: (theme: string) => void) {
  const themes = new Map<symbol, string>();
  return {
    set(owner: symbol, theme: string) {
      themes.delete(owner);
      themes.set(owner, theme);
      setTheme(theme);
    },
    release(owner: symbol) {
      if (!themes.delete(owner)) return;
      let activeTheme = DEFAULT_AMBIENT;
      for (const theme of themes.values()) activeTheme = theme;
      setTheme(activeTheme);
    },
  } satisfies ContinuousAmbientController;
}

export function useContinuousAmbient(theme: string) {
  const controller = useContext(ContinuousAmbientContext);
  const active = useContext(ContinuousAmbientActiveContext);
  if (!controller) {
    throw new Error("useContinuousAmbient must be used within ContinuousAmbient.");
  }
  const owner = useRef(Symbol("continuous-ambient"));

  useLayoutEffect(() => {
    if (active) controller.set(owner.current, theme);
    else controller.release(owner.current);
  }, [active, controller, theme]);

  useEffect(() => () => controller.release(owner.current), [controller]);
}
