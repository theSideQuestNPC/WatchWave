import { useQuery, setQueryData } from "@/lib/dataFetch";
import { getContinueRow } from "@/lib/progress";
import { getActiveId } from "@/lib/profileDb";

const CONTINUE_STALE_TIME = 5 * 60 * 1000;
const queryKey = (profileId: string) => ["continue-watching", profileId] as const;

function refreshActiveContinueRow() {
  const profileId = getActiveId();
  if (profileId) setQueryData(queryKey(profileId), getContinueRow());
}

if (typeof window !== "undefined") {
  window.addEventListener("pf-title-state", refreshActiveContinueRow);
  window.addEventListener("pf-active-profile", refreshActiveContinueRow);
  window.addEventListener("pf-storage", (event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    const profileId = getActiveId();
    if (!profileId) return;
    if (typeof detail !== "string" || detail === "batch") {
      refreshActiveContinueRow();
      return;
    }

    if (
      detail.includes(`_p_${profileId}_`) &&
      /_(continue|progress|titles)(?:_done)?$/.test(detail)
    ) {
      refreshActiveContinueRow();
    }
  });
  window.addEventListener("storage", (event) => {
    if (
      event.key &&
      /_(continue|progress|titles)(?:_done)?$/.test(event.key) &&
      event.key.includes(`_p_${getActiveId()}_`)
    ) {
      refreshActiveContinueRow();
    }
  });
}

export function useContinueRow(profileId: string | null) {
  const query = useQuery({
    queryKey: queryKey(profileId ?? "no-profile"),
    queryFn: async () => getContinueRow(),
    enabled: !!profileId,
    staleTime: CONTINUE_STALE_TIME,
  });
  return query.data ?? (profileId === getActiveId() ? getContinueRow() : []);
}
