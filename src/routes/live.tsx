import { createFileRoute, redirect } from "@tanstack/react-router";

// Keep existing links valid without importing or fetching the retired TV guide.
export const Route = createFileRoute("/live")({
  validateSearch: (search: Record<string, unknown>) => ({
    channel: typeof search.channel === "string" ? search.channel : "",
  }),
  beforeLoad: () => { throw redirect({ to: "/sports", statusCode: 301 }); },
});
