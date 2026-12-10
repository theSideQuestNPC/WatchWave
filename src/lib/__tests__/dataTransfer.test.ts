import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

const mocks = { getUser: mock(), rpc: mock(), from: mock() };
mock.module("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: mocks.getUser }, rpc: mocks.rpc, from: mocks.from },
}));
mock.module("../profileDb", () => ({ MAX_PROFILES: 5 }));

import type { WatchWaveExport } from "../dataTransfer";

const { applyImport, collectSettings, deviceDataKeysToClear, parseExportFile, planImport } =
  await import("../dataTransfer");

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
    expect(plan.titleStates[0]?.profileId).toBe("k");
  });
});

describe("replace import clears device lists", () => {
  it("targets only this account's My List, likes, history, progress and title states", async () => {
    const keys = [
      "pf_u_abc_p_p1_list",
      "pf_u_abc_p_p1_liked",
      "pf_u_abc_p_p2_history",
      "pf_u_abc_p_p2_continue",
      "pf_u_abc_p_p2_progress",
      "pf_u_abc_p_p1_titles",
      "pf_u_abc_p_p1_collections",
      "pf_u_abc_p_p_one_progress_done",
      "pf_u_abc_p_p1_collections_deleted",
      "pf_u_abc_active",
      "pf_u_other_p_p1_list",
      "pf_guest_p_p1_list",
    ];
    expect(deviceDataKeysToClear(keys, "abc")).toEqual(keys.slice(0, 9));
  });
});

describe("backup privacy and validation", () => {
  it("excludes another account's onboarding choices and global personal history", () => {
    expect(
      collectSettings(
        [
          ["ww_onboarding_genres_other", "[18]"],
          ["ww_search_history_v1", '["private"]'],
          ["ww_tracked_titles_v2", "[]"],
          ["pf_error_log", "[]"],
          ["ww_onboarding_genres_me", "[35]"],
        ],
        "me",
      ),
    ).toEqual({ "ww_onboarding_genres_{account}": "[35]" });
  });

  it("does not allow imported settings to inject cloud buckets or credentials", () => {
    expect(
      parseExportFile(
        JSON.stringify(
          file({
            settings: {
              "{account}_p_a_list": "[]",
              "{account}_db": "{}",
              pf_remember_me: "1",
              ww_onboarding_genres_other: "[]",
              pf_display_mode: "tv",
            },
          }),
        ),
      ).settings,
    ).toEqual({ pf_display_mode: "tv" });
  });

  it("strips nested account identifiers, PIN fields, credentials and prototype keys", () => {
    const parsed = parseExportFile(
      JSON.stringify(
        file({
          listItems: [
            {
              profileId: "a",
              list: "list",
              docId: "movie_1",
              data: JSON.parse(
                '{"id":1,"user_id":"other","nested":{"email":"test@example.invalid","pin_hash":"test","access_token":"test","__proto__":{"admin":true},"title":"Kept"}}',
              ),
            },
          ],
        }),
      ),
    );
    expect(parsed.listItems[0]?.data).toEqual({ id: 1, nested: { title: "Kept" } });
  });

  it("rejects duplicate and prototype profile identifiers", () => {
    const profile = file().profiles[0];
    if (!profile) throw new Error("Missing fixture");
    expect(() => parseExportFile(JSON.stringify(file({ profiles: [profile, profile] })))).toThrow(
      "duplicate",
    );
    expect(() =>
      parseExportFile(JSON.stringify(file({ profiles: [{ ...profile, id: "__proto__" }] }))),
    ).toThrow("invalid");
  });

  it("rejects truncated backups and unsupported versions before replace", () => {
    expect(() =>
      parseExportFile('{"kind":"watchwave-export","version":1,"profiles":[{}]}'),
    ).toThrow("arrays");
    expect(() => parseExportFile(JSON.stringify(file({ version: 0 })))).toThrow();
  });

  it("rejects more than 5 profiles", () => {
    expect(() =>
      parseExportFile(
        JSON.stringify(
          file({
            profiles: Array.from({ length: 6 }, (_, i) => ({
              id: String(i),
              name: String(i),
              avatar: "",
              kids: false,
              createdAt: 1,
            })),
          }),
        ),
      ),
    ).toThrow("too many profiles");
  });

  it("keeps custom collections in the backup", () => {
    const rows = [
      { profileId: "a", list: "collections", docId: "collection1", data: { name: "Favourites" } },
    ];
    expect(parseExportFile(JSON.stringify(file({ listItems: rows }))).listItems).toEqual(rows);
  });
});

describe("atomic account-scoped imports", () => {
  const storage = new Map<string, string>();
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );

  beforeEach(() => {
    mock.clearAllMocks();
    storage.clear();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        get length() {
          return storage.size;
        },
        key: (i: number) => [...storage.keys()][i] ?? null,
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
    });
    mocks.getUser.mockResolvedValue({ data: { user: { id: "me" } }, error: null });
    mocks.from.mockReturnValue({
      select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
    });
    mocks.rpc.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorageDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("rejects an account mismatch before reading or writing data", async () => {
    await expect(applyImport("other", file(), "replace")).rejects.toThrow("this account");
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("keeps device data unchanged when the transaction fails", async () => {
    storage.set("pf_u_me_p_a_list", "old");
    mocks.rpc.mockResolvedValue({ error: new Error("Connection lost") });
    await expect(applyImport("me", file(), "replace")).rejects.toThrow("Connection lost");
    expect(storage.get("pf_u_me_p_a_list")).toBe("old");
  });

  it("replaces through one transaction, then clears only the importing account", async () => {
    storage.set("pf_u_me_p_a_list", "old");
    storage.set("pf_u_other_p_a_list", "private");
    await applyImport("me", file(), "replace");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "import_watchwave_data",
      expect.objectContaining({ p_mode: "replace", p_profiles: file().profiles }),
    );
    expect(storage.has("pf_u_me_p_a_list")).toBe(false);
    expect(storage.get("pf_u_other_p_a_list")).toBe("private");
  });
});
