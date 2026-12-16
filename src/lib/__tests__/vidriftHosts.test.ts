import { describe, expect, it } from "vitest";
import {
  VIDRIFT_HOSTS,
  nextVidriftHostStep,
  vidriftHostOrder,
  withVidriftHost,
} from "@/lib/vidriftHosts";

describe("vidrift player addresses", () => {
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

  it("reports a failure only after the last address stayed silent", () => {
    expect(nextVidriftHostStep(0, 2)).toBe(1);
    expect(nextVidriftHostStep(1, 2)).toBeNull();
  });
});
