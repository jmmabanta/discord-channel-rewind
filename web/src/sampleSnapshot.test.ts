import { describe, expect, it } from "vitest";
import {
  isSampleRewindToken,
  loadSampleRewindSnapshot,
  resolveSampleRewindYear,
  SAMPLE_REWIND_TOKEN,
} from "./sampleSnapshot";

describe("isSampleRewindToken", () => {
  it("matches only the exact sample rewind token", () => {
    expect(isSampleRewindToken(SAMPLE_REWIND_TOKEN)).toBe(true);
    expect(isSampleRewindToken("SAMPLE")).toBe(false);
    expect(isSampleRewindToken("sample-2")).toBe(false);
    expect(isSampleRewindToken("")).toBe(false);
  });
});

describe("resolveSampleRewindYear", () => {
  it("uses a valid explicit build year", () => {
    expect(resolveSampleRewindYear(2025, new Date("2028-03-01T00:00:00.000Z"))).toBe(2025);
  });

  it("falls back to the previous UTC year when build year is missing or invalid", () => {
    const now = new Date("2027-01-02T00:00:00.000Z");
    expect(resolveSampleRewindYear(undefined, now)).toBe(2026);
    expect(resolveSampleRewindYear(2014, now)).toBe(2026);
    expect(resolveSampleRewindYear(2101, now)).toBe(2026);
    expect(resolveSampleRewindYear(2025.5, now)).toBe(2026);
    expect(resolveSampleRewindYear(Number.NaN, now)).toBe(2026);
  });
});

describe("loadSampleRewindSnapshot", () => {
  it("lazy-loads the sample snapshot from @rewind/core/sample", async () => {
    const snapshot = await loadSampleRewindSnapshot(2026);
    expect(snapshot.channelName).toBe("sample-channel");
    expect(snapshot.year).toBe(2026);
    expect(snapshot.timezone).toBe("UTC");
    expect(snapshot.categories).toHaveLength(5);
    expect(snapshot.customEmojis?.["900000000000000001"]?.name).toBe("shipit");
  });
});
