import type { ResolvedServerUrls } from "vite";

export const SAMPLE_QUERY_PARAM = "r";
export const SAMPLE_QUERY_VALUE = "sample";

export function isSampleModeEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export function appendSampleQuery(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.searchParams.set(SAMPLE_QUERY_PARAM, SAMPLE_QUERY_VALUE);
  return url.toString();
}

export function withSampleQueryUrls(urls: ResolvedServerUrls): ResolvedServerUrls {
  return {
    local: urls.local.map(appendSampleQuery),
    network: urls.network.map(appendSampleQuery),
  };
}
