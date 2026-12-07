import { expect, test } from "bun:test";
import { withVidriftInterface } from "../vidriftInterface";

const EMBED = "https://embed.vidrift.net/movie/550";

test("uses a 1.2 interface scale on desktop and tablet", () => {
  const url = new URL(withVidriftInterface(EMBED, false));
  expect(url.searchParams.get("uiScale")).toBe("1.2");
});

test("uses a 1 interface scale on phones", () => {
  const url = new URL(withVidriftInterface(EMBED, true));
  expect(url.searchParams.get("uiScale")).toBe("1");
});

test("uses sentence-case labels", () => {
  const url = new URL(withVidriftInterface(EMBED, false));
  expect(url.searchParams.get("caps")).toBe("0");
});

test("matches the app's Inter typeface", () => {
  const url = new URL(withVidriftInterface(EMBED, false));
  expect(url.searchParams.get("font")).toBe("Inter");
});

test("enables Vidrift's native download button", () => {
  const url = new URL(withVidriftInterface(EMBED, false));
  expect(url.searchParams.get("download")).toBe("1");
});
