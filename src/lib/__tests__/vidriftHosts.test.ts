import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VIDRIFT_HOSTS,
  VIDRIFT_LOAD_TIMEOUT_MS,
  watchVidriftLoad,
  nextVidriftHostStep,
  vidriftHostOrder,
  withVidriftHost,
} from "@/lib/vidriftHosts";

describe("vidrift player addresses", () => {
  afterEach(() => vi.useRealTimers());

  it("does not retry a loaded player that sends no messages", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    const onLoad = watchVidriftLoad(retry);
    onLoad();
    vi.advanceTimersByTime(VIDRIFT_LOAD_TIMEOUT_MS * 2);
    expect(retry).not.toHaveBeenCalled();
  });

  it("allows loads longer than 12 seconds before retrying a stalled address", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    watchVidriftLoad(retry);
    vi.advanceTimersByTime(20_000);
    expect(retry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(VIDRIFT_LOAD_TIMEOUT_MS - 20_000);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending retry when the attempt closes", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    const close = watchVidriftLoad(retry);
    close();
    vi.advanceTimersByTime(VIDRIFT_LOAD_TIMEOUT_MS);
    expect(retry).not.toHaveBeenCalled();
  });
  it("tries every address, starting with the one that last worked", () => {
    expect(vidriftHostOrder(null)).toEqual([...VIDRIFT_HOSTS]);
    expect(vidriftHostOrder("embed.vidrift.in")).toEqual(["embed.vidrift.in", "embed.vidrift.net"]);
    expect(vidriftHostOrder("evil.example")).toEqual([...VIDRIFT_HOSTS]);
  });

  it("moves a player link to the backup address without changing the title or options", () => {
    expect(
      withVidriftHost("https://embed.vidrift.net/embed/tv/1/2/3?exit=1&dub=1", "embed.vidrift.in"),
    ).toBe("https://embed.vidrift.in/embed/tv/1/2/3?exit=1&dub=1");
  });

  it("leaves links from other players alone", () => {
    const other = "https://www.youtube.com/embed/abc";
    expect(withVidriftHost(other, "embed.vidrift.in")).toBe(other);
  });

  it("reports a failure only after the last address failed to load", () => {
    expect(nextVidriftHostStep(0, 2)).toBe(1);
    expect(nextVidriftHostStep(1, 2)).toBeNull();
  });
});
