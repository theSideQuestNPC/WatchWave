import { afterEach, describe, expect, it } from "bun:test";
import { featuresForGuest, parseExperimentalFeatures } from "../experimentalFeatures";
import { setStorageAuth } from "../profileDb";
import { setTitleStateAuth, toggleLike, toggleDislike, getTitleState } from "../titleState";
import { createUserCollection } from "../userCollections";
import { getMatchPercentile } from "../recommendationEngine";
import { ensureGuestProfile } from "../profileDb";
import { storage, setStorageAuthState } from "../storage";

const item = {
  id: 123,
  type: "movie" as const,
  title: "Guest test movie",
  poster: "",
  backdrop: "",
  overview: "",
};
afterEach(() => {
  setStorageAuth({ kind: "none" });
  setTitleStateAuth({ kind: "none" });
});
describe("guest access limits", () => {
  it("keeps experimental features except Christmas", () => {
    const features = parseExperimentalFeatures({
      enabled: true,
      surpriseMe: true,
      finishPlanner: true,
    });
    expect(featuresForGuest(features, true)).toEqual({ ...features, christmasMode: false });
    expect(featuresForGuest(features, false)).toEqual(features);
  });
  it("blocks collection creation", () => {
    setStorageAuth({ kind: "guest" });
    expect(
      createUserCollection("Guest category", "", [
        item,
        { ...item, id: 124 },
        { ...item, id: 125 },
      ]),
    ).toBeNull();
  });
  it("blocks likes without saving a title", () => {
    setTitleStateAuth({ kind: "guest" });
    expect(toggleLike(item)).toBe(false);
    expect(getTitleState("movie", item.id)?.liked).not.toBe(true);
  });
  it("blocks dislikes without saving a title", () => {
    setTitleStateAuth({ kind: "guest" });
    expect(toggleDislike(item)).toBe(false);
    expect(getTitleState("movie", item.id)?.disliked).not.toBe(true);
  });
  it("does not compute guest match percentages", () => {
    setStorageAuth({ kind: "guest" });
    expect(getMatchPercentile(item)).toBe(0);
  });
  it("keeps guest playback progress in its local namespace", () => {
    setStorageAuth({ kind: "guest" });
    setStorageAuthState({ kind: "guest" });
    ensureGuestProfile();
    storage.setProgress("movie", item.id, 0, 0, 120, 600);
    expect(storage.getProgress("movie", item.id)?.position).toBe(120);
    expect(localStorage.getItem("pf_guest_p_guest_progress")).toContain('"position":120');
    setStorageAuthState({ kind: "none" });
  });
});
