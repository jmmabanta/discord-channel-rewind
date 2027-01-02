import { describe, expect, it } from "vitest";
import { DEFAULT_GITHUB_REPO_URL, resolveGithubRepoUrl } from "./githubRepo";

describe("resolveGithubRepoUrl", () => {
  it("returns the default repo URL when unset or blank", () => {
    expect(resolveGithubRepoUrl(undefined)).toBe(DEFAULT_GITHUB_REPO_URL);
    expect(resolveGithubRepoUrl("")).toBe(DEFAULT_GITHUB_REPO_URL);
    expect(resolveGithubRepoUrl("   \n")).toBe(DEFAULT_GITHUB_REPO_URL);
  });

  it("returns valid http(s) URLs trimmed of surrounding whitespace", () => {
    expect(resolveGithubRepoUrl("  https://github.com/example/my-rewind \n")).toBe(
      "https://github.com/example/my-rewind",
    );
    expect(resolveGithubRepoUrl("http://localhost:3000/repo")).toBe("http://localhost:3000/repo");
  });

  it("falls back to the default repo URL for invalid or non-http(s) URLs", () => {
    expect(resolveGithubRepoUrl("not-a-url")).toBe(DEFAULT_GITHUB_REPO_URL);
    expect(resolveGithubRepoUrl("github.com/example/repo")).toBe(DEFAULT_GITHUB_REPO_URL);
    expect(resolveGithubRepoUrl("javascript:alert(1)")).toBe(DEFAULT_GITHUB_REPO_URL);
    expect(resolveGithubRepoUrl("ftp://example.com/repo")).toBe(DEFAULT_GITHUB_REPO_URL);
  });
});
