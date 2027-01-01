import { getGcpAccessToken } from "./auth.js";

export interface TriggerCloudRunJobOptions {
  projectId: string;
  region: string;
  jobName: string;
  envOverrides: Record<string, string>;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => Promise<string>;
}

export async function triggerCloudRunJob(options: TriggerCloudRunJobOptions): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = await (options.getAccessToken ?? (() => getGcpAccessToken(fetchImpl)))();
  const url = `https://run.googleapis.com/v2/projects/${encodeURIComponent(options.projectId)}/locations/${encodeURIComponent(options.region)}/jobs/${encodeURIComponent(options.jobName)}:run`;

  const env = Object.entries(options.envOverrides).map(([name, value]) => ({ name, value }));

  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      overrides: {
        containerOverrides: [{ env }],
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Cloud Run Job trigger failed (HTTP ${res.status}): ${text}`);
  }
}
