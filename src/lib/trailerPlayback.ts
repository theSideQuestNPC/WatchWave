export function canPlayTrailer(visible: boolean, hidden: boolean, blocked: boolean): boolean {
  return visible && !hidden && !blocked;
}

/**
 * Best-effort log suppressor for noisy YouTube iframe postMessage handlers.
 * The iframe side keeps sending events; this only gates what the app re-emits
 * through `console` so the network tab still shows the real requests.
 */
export function quietYouTubeHandlers() {
  const originals = new Map<string, () => void>();
  const block = (name: keyof Console) => {
    const original = console[name] as typeof console.error;
    const wrapper = function (this: unknown, ...args: unknown[]) {
      const text = typeof args[0] === "string" ? args[0] : "";
      if (
        typeof text === "string" &&
        /listening|alreadyInitialized|onError|infoDelivery|command|postMessage|youtube/i.test(
          text,
        )
      ) {
        return;
      }
      original.apply(this, args);
    };
    originals.set(name, () => {
      (console[name] as typeof wrapper) = original;
    });
    (console[name] as typeof wrapper) = wrapper;
  };
  block("error");
  block("warn");
  block("log");
  return () => originals.forEach((restore) => restore());
}
