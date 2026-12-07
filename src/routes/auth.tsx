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
      { property: "og:title", content: "Sign In — WatchWave" },
      { property: "og:description", content: "Sign in or create a WatchWave account to discover movies, TV shows, anime, live TV, and live sports." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});
