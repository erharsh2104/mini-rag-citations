import { NextResponse } from "next/server";
import { ApiError } from "./errors";
import { log } from "./log";

const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(req: Request, bucket: string, limit: number, windowMs = 60_000) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = `${bucket}:${ip}`;
  const t = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt < t) {
    buckets.set(key, { count: 1, resetAt: t + windowMs });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (v.resetAt < t) buckets.delete(k);
    return;
  }
  entry.count += 1;
  if (entry.count > limit) {
    throw new ApiError(429, "rate_limited", "Too many requests. Please slow down for a minute.");
  }
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError(400, "bad_json", "Request body must be valid JSON.");
  }
}

export async function handle(route: string, fn: () => Promise<unknown>): Promise<NextResponse> {
  const id = crypto.randomUUID().slice(0, 8);
  const t0 = performance.now();
  try {
    const data = await fn();
    log("info", "request ok", { route, id, ms: Math.round(performance.now() - t0) });
    return NextResponse.json(data, { headers: { "x-request-id": id } });
  } catch (err) {
    if (err instanceof ApiError) {
      log("warn", "request failed", { route, id, status: err.status, code: err.code });
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status });
    }
    log("error", "unhandled error", { route, id, err: String(err) });
    return NextResponse.json(
      { error: { code: "internal_error", message: "Something went wrong on the server." } },
      { status: 500 },
    );
  }
}
