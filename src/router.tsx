import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    // Prefetch a route's code + loader data as soon as the user hovers/taps
    // a link, so most navigations feel instant.
    defaultPreload: "intent",
    defaultPreloadDelay: 40,
    // Reuse preloaded data for 30s instead of refetching on navigation.
    defaultPreloadStaleTime: 30_000,
    defaultStaleTime: 30_000,
  });
};
