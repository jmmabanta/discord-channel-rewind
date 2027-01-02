import type { RewindSnapshot } from "@rewind/core";

export const SAMPLE_REWIND_TOKEN = "sample";

export function isSampleRewindToken(token: string): boolean {
  return token === SAMPLE_REWIND_TOKEN;
}

function getBuildSampleRewindYear(): number | undefined {
  return typeof __SAMPLE_REWIND_YEAR__ === "number" ? __SAMPLE_REWIND_YEAR__ : undefined;
}

export function resolveSampleRewindYear(
  buildYear: number | undefined = getBuildSampleRewindYear(),
  now: Date = new Date(),
): number {
  if (
    typeof buildYear === "number" &&
    Number.isInteger(buildYear) &&
    buildYear >= 2015 &&
    buildYear <= 2100
  ) {
    return buildYear;
  }
  return now.getUTCFullYear() - 1;
}

export async function loadSampleRewindSnapshot(
  year: number = resolveSampleRewindYear(),
): Promise<RewindSnapshot> {
  const { buildSampleRewindSnapshot } = await import("@rewind/core/sample");
  return buildSampleRewindSnapshot({ year, timezone: "UTC" });
}
