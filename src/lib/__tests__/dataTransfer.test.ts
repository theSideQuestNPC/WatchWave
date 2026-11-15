import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("../profileDb", () => ({ MAX_PROFILES: 5 }));

import { collectSettings, parseExportFile, planImport, type WatchWaveExport } from "../dataTransfer";

const file = (over: Partial<WatchWaveExport> = {}): WatchWaveExport => ({
  kind: "watchwave-export",
  version: 1,
  exportedAt: "2026-11-13T00:00:00Z",
  profiles: [
    { id: "a", name: "Robson", avatar: "", kids: false, createdAt: 1 },
    { id: "b", name: "Kids", avatar: "", kids: true, createdAt: 2 },
  ],
  listItems: [
    { profileId: "a", list: "list", docId: "movie_1", data: { id: 1 } },
    { profileId: "b", list: "liked", docId: "tv_2", data: { id: 2 } },
  ],
  titleStates: [{ profileId: "b", docId: "tv_2", data: { status: "watched" } }],
  settings: {},
  ...over,
});

describe("data export/import", () => {
  it("rejects files that aren't WatchWave exports", () => {
    expect(() => parseExportFile('{"kind":"other"}')).toThrow("isn't a WatchWave export");
    expect(() => parseExportFile("not json")).toThrow("isn't a WatchWave export");
  });

  it("drops rows for unknown profiles and unknown lists", () => {
    const parsed = parseExportFile(
      JSON.stringify(
        file({
          listItems: [
            { profileId: "a", list: "list", docId: "movie_1", data: { id: 1 } },
            { profileId: "zzz", list: "list", docId: "movie_2", data: { id: 2 } },
            { profileId: "a", list: "hacked", docId: "movie_3", data: { id: 3 } },
          ],
        }),
      ),
    );
    expect(parsed.listItems.map((r) => r.docId)).toEqual(["movie_1"]);
  });

  it("never exports PIN, sign-in or other accounts' keys", () => {
    const out = collectSettings(
      [
        ["pf_display_mode", "tv"],
        ["pf_u_me_p_a_list", "[]"],
        ["pf_u_me_db", "{}"],
        ["pf_u_me_p_a_spoilers", "{}"],
        ["pf_u_other_p_x_spoilers", "{}"],
        ["ww_password_set_v1_me", "1"],
        ["sb-abc-auth-token", "secret"],
        ["pf_browser_alive_at", "1"],
        ["ww_onboarding_genres_me", "[]"],
      ],
      "me",
    );
    expect(out).toEqual({
      pf_display_mode: "tv",
      "{account}_p_a_spoilers": "{}",
      "ww_onboarding_genres_{account}": "[]",
    });
  });

  it("maps profiles by id then name and stops at the 5-profile limit", () => {
    const plan = planImport(
      file({
        profiles: [
          { id: "a", name: "Robson", avatar: "", kids: false, createdAt: 1 },
          { id: "b", name: "kids", avatar: "", kids: true, createdAt: 2 },
          { id: "c", name: "New", avatar: "", kids: false, createdAt: 3 },
          { id: "d", name: "Extra", avatar: "", kids: false, createdAt: 4 },
        ],
      }),
      [
        { id: "a", name: "Someone" },
        { id: "k", name: "Kids" },
        { id: "x", name: "X" },
        { id: "y", name: "Y" },
      ],
    );
    expect(plan.map).toEqual({ a: "a", b: "k", c: "c" });
    expect(plan.create.map((p) => p.id)).toEqual(["c"]);
    expect(plan.skipped).toEqual(["Extra"]);
    expect(plan.titleStates[0].profileId).toBe("k");
  });
});

describe("replace import clears device lists", () => {
  it("targets only this account's My List, likes, history, progress and title states", async () => {
    const { deviceDataKeysToClear } = await import("../dataTransfer");
    const keys = [
      "pf_u_abc_p_p1_list",
      "pf_u_abc_p_p1_liked",
      "pf_u_abc_p_p2_history",
      "pf_u_abc_p_p2_continue",
      "pf_u_abc_p_p2_progress",
      "pf_u_abc_p_p1_titles",
      "pf_u_abc_p_p1_collections",
      "pf_u_abc_active",
      "pf_u_other_p_p1_list",
      "pf_guest_p_p1_list",
    ];
    expect(deviceDataKeysToClear(keys, "abc")).toEqual(keys.slice(0, 6));
  });
});
