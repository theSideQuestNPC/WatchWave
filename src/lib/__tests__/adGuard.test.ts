// Regression tests for the parent-window ad guard.
//
// These tests exercise the real browser-like DOM environment provided by the
// Bun test setup, without altering the production guard logic.

import { beforeAll, beforeEach, describe, expect, it } from "bun:test";

beforeAll(async () => {
  const mod = await import("../adGuard");
  mod.installAdGuard();
});

beforeEach(() => {
  document.body.classList.remove("ww-player-open");
  document.body.innerHTML = "";
});

describe("adGuard", () => {
  it("blocks target=_blank click hijacks while the player is open", () => {
    document.body.classList.add("ww-player-open");
    const anchor = document.createElement("a");
    anchor.href = "https://ads.example.com";
    anchor.target = "_blank";
    document.body.append(anchor);

    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      composed: true,
    });

    anchor.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("lets normal target=_blank clicks through when the player is closed", () => {
    const anchor = document.createElement("a");
    anchor.href = "https://ads.example.com";
    anchor.target = "_blank";
    document.body.append(anchor);

    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      composed: true,
    });

    anchor.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("prompts on beforeunload only while the player is open", () => {
    const closedEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closedEvent);
    expect(closedEvent.returnValue).toBeUndefined();

    document.body.classList.add("ww-player-open");
    const openEvent = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(openEvent);
    expect(openEvent.returnValue).toBe("");
  });

  it("freezes window.onbeforeunload so embeds can't clear the guard", () => {
    window.onbeforeunload = () => "hijack";
    expect(window.onbeforeunload).toBeNull();
  });

  it("removes injected overlay divs while the player is open", async () => {
    document.body.classList.add("ww-player-open");
    const ad = document.createElement("div");
    ad.style.position = "fixed";
    ad.style.zIndex = "2147483647";
    ad.style.opacity = "0";
    document.body.appendChild(ad);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.body.contains(ad)).toBe(false);
  });
});
