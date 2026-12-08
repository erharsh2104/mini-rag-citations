import { ApiError } from "./errors";
import { log } from "./log";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchJson<T>(
  provider: string,
  url: string,
  init: RequestInit,
  { retries = 2, timeoutMs = 30_000 }: { retries?: number; timeoutMs?: number } = {},
): Promise<T> {
  let lastStatus = 0;
  let lastBody = "";
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return (await res.json()) as T;

      lastStatus = res.status;
      lastBody = (await res.text()).slice(0, 300);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === retries) break;

      const retryAfter = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 600 * 2 ** attempt;
      log("warn", "provider retry", { provider, status: res.status, attempt, wait });
      await sleep(wait);
    } catch (err) {
      if (attempt === retries) {
        log("error", "provider network error", { provider, err: String(err) });
        throw new ApiError(504, "provider_unreachable", `${provider} did not respond in time. Please try again.`);
      }
      await sleep(600 * 2 ** attempt);
    }
  }

  log("error", "provider error", { provider, status: lastStatus, body: lastBody });
  if (lastStatus === 429) {
    throw new ApiError(429, "provider_rate_limited", `${provider} rate limit reached (free tier). Wait a moment and retry.`);
  }
  if (lastStatus === 401 || lastStatus === 403) {
    throw new ApiError(500, "provider_auth", `${provider} rejected the API key. Check server configuration.`);
  }
  throw new ApiError(502, "provider_error", `${provider} returned an error (${lastStatus}).`);
}
