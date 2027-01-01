import { describe, expect, it } from "vitest";
import { appendSampleQuery, isSampleModeEnabled, withSampleQueryUrls } from "./sampleModeUrls";

describe("isSampleModeEnabled", () => {
  it("returns true only when explicitly enabled", () => {
    expect(isSampleModeEnabled("true")).toBe(true);
    expect(isSampleModeEnabled(" TRUE ")).toBe(true);
    expect(isSampleModeEnabled("false")).toBe(false);
    expect(isSampleModeEnabled("")).toBe(false);
    expect(isSampleModeEnabled(undefined)).toBe(false);
  });
});

describe("appendSampleQuery", () => {
  it("appends ?r=sample to root URLs", () => {
    expect(appendSampleQuery("http://localhost:5173/")).toBe("http://localhost:5173/?r=sample");
    expect(appendSampleQuery("http://10.88.0.2:5173/")).toBe("http://10.88.0.2:5173/?r=sample");
  });

  it("is idempotent when ?r=sample is already present", () => {
    expect(appendSampleQuery("http://localhost:5173/?r=sample")).toBe(
      "http://localhost:5173/?r=sample",
    );
  });
});

describe("withSampleQueryUrls", () => {
  it("appends ?r=sample to both local and network URL lists", () => {
    expect(
      withSampleQueryUrls({
        local: ["http://localhost:5173/"],
        network: ["http://10.88.0.2:5173/", "http://192.168.1.10:5173/"],
      }),
    ).toEqual({
      local: ["http://localhost:5173/?r=sample"],
      network: ["http://10.88.0.2:5173/?r=sample", "http://192.168.1.10:5173/?r=sample"],
    });
  });
});
