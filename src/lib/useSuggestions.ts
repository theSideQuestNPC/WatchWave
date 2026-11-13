// =============================================================
// useSuggestions.ts — debounced typo-tolerant search predictions
// =============================================================
import { useEffect, useRef, useState } from "react";
import { suggestTitles, type SuggestResult } from "@/lib/searchSuggest";

const EMPTY: SuggestResult = { suggestions: [], correction: "" };
const cache = new Map<string, SuggestResult>();

export function useSuggestions(query: string, enabled = true, delay = 220) {
  const [result, setResult] = useState<SuggestResult>(EMPTY);
  const [loading, setLoading] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) {
      setResult(EMPTY);
      setLoading(false);
      return;
    }
    const cached = cache.get(q.toLowerCase());
    if (cached) {
      setResult(cached);
      setLoading(false);
      return;
    }
    const id = ++reqId.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      suggestTitles(q)
        .then((r) => {
          cache.set(q.toLowerCase(), r);
          if (reqId.current === id) setResult(r);
        })
        .catch(() => {
          if (reqId.current === id) setResult(EMPTY);
        })
        .finally(() => {
          if (reqId.current === id) setLoading(false);
        });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [query, enabled, delay]);

  return { ...result, loading };
}
