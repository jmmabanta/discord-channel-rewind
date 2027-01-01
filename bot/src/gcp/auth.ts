const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

let cachedToken: { token: string; expiresAtMs: number } | null = null;

export function clearGcpTokenCache(): void {
  cachedToken = null;
}

export async function getGcpAccessToken(fetchImpl: typeof fetch = fetch): Promise<string> {
  const envToken = process.env.GCP_ACCESS_TOKEN?.trim();
  if (envToken) {
    return envToken;
  }

  const now = Date.now();
  if (cachedToken && cachedToken.expiresAtMs > now + 60_000) {
    return cachedToken.token;
  }

  const res = await fetchImpl(METADATA_TOKEN_URL, {
    headers: { "Metadata-Flavor": "Google" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Failed to obtain GCP metadata access token (HTTP ${res.status}): ${body}`);
  }

  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    throw new Error("GCP metadata server returned an empty access_token.");
  }

  const expiresInSec = typeof json.expires_in === "number" ? json.expires_in : 300;
  cachedToken = {
    token: json.access_token,
    expiresAtMs: now + expiresInSec * 1000,
  };
  return json.access_token;
}
