import { useMemo, useState, type ReactNode } from "react";
import {
  AmbientColorContext,
  ContinuousAmbientActiveContext,
  ContinuousAmbientContext,
  createContinuousAmbientController,
  DEFAULT_AMBIENT,
} from "@/lib/continuousAmbient";

export function ContinuousAmbientScope({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  return (
    <ContinuousAmbientActiveContext.Provider value={active}>
      {children}
    </ContinuousAmbientActiveContext.Provider>
  );
}

export function ContinuousAmbient({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(DEFAULT_AMBIENT);
  const controller = useMemo(() => createContinuousAmbientController(setTheme), []);

  return (
    <AmbientColorContext.Provider value={theme}>
      <ContinuousAmbientContext.Provider value={controller}>
        <div className="relative isolate min-h-screen">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0"
            style={{ backgroundColor: theme }}
          />
          <div className="relative z-10">{children}</div>
        </div>
      </ContinuousAmbientContext.Provider>
    </AmbientColorContext.Provider>
  );
}
