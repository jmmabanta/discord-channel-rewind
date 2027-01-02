export const DEFAULT_GITHUB_REPO_URL = "https://github.com/jmmabanta/discord-channel-rewind";

export function resolveGithubRepoUrl(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) {
    return DEFAULT_GITHUB_REPO_URL;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return trimmed;
    }
  } catch {
    // Fall through to default URL for malformed values.
  }

  return DEFAULT_GITHUB_REPO_URL;
}
