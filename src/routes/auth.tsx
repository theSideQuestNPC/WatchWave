import { createFileRoute } from "@tanstack/react-router";
import { AuthPage } from "@/components/AuthPageView";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign In — WatchWave" },
      {
        name: "description",
        content:
          "Sign in or create a WatchWave account to discover movies, TV shows, anime, live TV, and live sports.",
      },
    ],
  }),
  component: AuthPage,
});
