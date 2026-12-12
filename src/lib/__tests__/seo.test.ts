import { expect, test } from "bun:test";
import { DEFAULT_SHARE_IMAGE, publicPageHead, SPORTS_SHARE_IMAGE } from "../seo";

test("public pages use self-referencing search URLs and the branded large share card", () => {
  const head = publicPageHead({
    path: "/movies",
    title: "Movies — WatchWave",
    description: "Discover movies on WatchWave.",
  });

  expect(head.links).toEqual([{ rel: "canonical", href: "https://watchwave.pro/movies" }]);
  expect(head.meta).toContainEqual({ property: "og:url", content: "https://watchwave.pro/movies" });
  expect(head.meta).toContainEqual({ property: "og:image", content: DEFAULT_SHARE_IMAGE });
  expect(head.meta).toContainEqual({ property: "og:image:width", content: "1200" });
  expect(head.meta).toContainEqual({ property: "og:image:height", content: "630" });
  expect(head.meta).toContainEqual({ name: "twitter:image", content: DEFAULT_SHARE_IMAGE });
  expect(head.meta).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
});

test("Sports uses its dedicated branded preview image", () => {
  const head = publicPageHead({
    path: "/sports",
    title: "Sports — WatchWave",
    description: "Browse sports on WatchWave.",
    image: SPORTS_SHARE_IMAGE,
  });

  expect(head.meta).toContainEqual({ property: "og:image", content: SPORTS_SHARE_IMAGE });
  expect(head.links[0]?.href).toBe("https://watchwave.pro/sports");
});
