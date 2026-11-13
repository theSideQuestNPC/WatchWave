import { describe, expect, it } from "bun:test";

import {
  buildLiveGuide,
  formatTimeRange,
  getStreamFreeLiveSources,
  getStreamFreePlayableSources,
} from "../liveTv";
import { isEnglishEpgText } from "../epgText";

describe("StreamFree playback sources", () => {
  it("keeps only valid HTTPS sources", () => {
    const sources = [
      { quality: "HD", url: "https://streams.example/live.m3u8" },
      { quality: "SD", url: "http://streams.example/live.m3u8" },
      { quality: "SD", url: "not a URL" },
    ];

    expect(getStreamFreePlayableSources(sources)).toEqual([sources[0]]);
  });

  describe("Live TV schedule formatting", () => {
    it("returns a safe fallback for invalid programme times", () => {
      expect(
        formatTimeRange({
          title: "Unknown schedule",
          start: "not-a-date",
          stop: "also-not-a-date",
        }),
      ).toBe("Time unavailable");
    });

    it("returns a safe fallback when a programme ends before it starts", () => {
      expect(
        formatTimeRange({
          title: "Reversed schedule",
          start: "2026-11-11T18:00:00Z",
          stop: "2026-11-11T17:00:00Z",
        }),
      ).toBe("Time unavailable");
    });
  });

  it("does not treat non-live sources as live playback", () => {
    expect(getStreamFreeLiveSources({ live_sources: [] })).toEqual([]);
  });

  it("recognizes live sources marked by the streams feed", () => {
    const sources = [
      { quality: "HD", url: "https://streams.example/live.m3u8", live: true },
      { quality: "SD", url: "https://streams.example/replay.m3u8", live: false },
    ];

    expect(getStreamFreeLiveSources({ sources })).toEqual([sources[0]]);
  });

  it("prefers the dedicated live source list when provided", () => {
    const liveSource = { quality: "HD", url: "https://streams.example/live.m3u8" };

    expect(
      getStreamFreeLiveSources({
        live_sources: [liveSource],
        sources: [{ quality: "SD", url: "https://streams.example/replay.m3u8", live: true }],
      }),
    ).toEqual([liveSource]);
  });

  it("filters non-English guide titles and retains current English listings", () => {
    const now = Date.now();
    const guide = buildLiveGuide(
      {
        channels: [
          {
            id: "nick-jr",
            now: {
              title: "汪汪隊立大功",
              start: new Date(now - 30 * 60_000).toISOString(),
              stop: new Date(now + 30 * 60_000).toISOString(),
            },
            next: {
              title: "汪汪隊立大功",
              start: new Date(now + 30 * 60_000).toISOString(),
              stop: new Date(now + 60 * 60_000).toISOString(),
            },
            programmes: [
              {
                title: "汪汪隊立大功",
                start: new Date(now - 30 * 60_000).toISOString(),
                stop: new Date(now + 30 * 60_000).toISOString(),
              },
              {
                title: "Paw Patrol",
                start: new Date(now + 30 * 60_000).toISOString(),
                stop: new Date(now + 60 * 60_000).toISOString(),
              },
            ],
          },
        ],
      },
      { channels: [{ id: "nick-jr", name: "Nick Jr." }] },
    );

    expect(isEnglishEpgText("汪汪隊立大功")).toBe(false);
    expect(guide.channels[0].now).toBeNull();
    expect(guide.channels[0].next?.title).toBe("Paw Patrol");
    expect(guide.channels[0].programmes?.map((programme) => programme.title)).toEqual([
      "Paw Patrol",
    ]);
  });
});
