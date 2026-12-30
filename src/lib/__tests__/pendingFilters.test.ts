// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_FILTERS } from "../searchFilters";
import { setPendingFilters, takePendingFilters } from "../pendingFilters";

afterEach(() => {
  setPendingFilters({ ...DEFAULT_FILTERS });
  localStorage.clear();
});

describe("temporary navbar search filters", () => {
  it("hands navbar choices to Search once, leaving the next visit unfiltered", () => {
    setPendingFilters({ ...DEFAULT_FILTERS, tab: "anime", minRating: 8 });
    expect(takePendingFilters()).toMatchObject({ tab: "anime", minRating: 8 });
    expect(takePendingFilters()).toEqual(DEFAULT_FILTERS);
  });

  it("discards old device-saved filters instead of restoring them", () => {
    localStorage.setItem("ww_pending_filters_v1", JSON.stringify({ tab: "anime", minRating: 8 }));
    expect(takePendingFilters()).toEqual(DEFAULT_FILTERS);
    expect(localStorage.getItem("ww_pending_filters_v1")).toBeNull();
  });

  it("never saves new navbar choices on the device", () => {
    setPendingFilters({ ...DEFAULT_FILTERS, tab: "movies" });
    expect(localStorage.getItem("ww_pending_filters_v1")).toBeNull();
    expect(takePendingFilters().tab).toBe("movies");
  });
});