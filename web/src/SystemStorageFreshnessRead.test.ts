import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const observedAt = "2026-12-09T10:00:00Z";
const checkedAt = "2026-12-09T10:00:10Z";
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["fresh snapshot", "available", false, observedAt, true],
  ["no samples", "unavailable", false, null, true],
  ["stale snapshot", "unavailable", true, observedAt, true],
  ["future snapshot", "unavailable", false, "2026-12-09T10:00:20Z", true],
  ["stale cannot be available", "available", true, observedAt, false],
  ["stale needs a snapshot", "unavailable", true, null, false],
  ["available needs a snapshot", "available", false, null, false],
  ["warming up is metric-level", "warming_up", false, observedAt, false],
  ["unsupported is metric-level", "unsupported", false, observedAt, false],
] as const)("%s", async (_name, availability, stale, observed, allowed) => {
  const payload = {
    instance: "local-api", availability, stale, observedAt: observed, checkedAt,
    storage: [], total: 0, page: 1, pageSize: 20,
  };
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = systemAPI.storage(1, 20, signal);
  if (allowed) await expect(result).resolves.toEqual(payload);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/storage?instance=local-api&page=1&pageSize=20",
    expect.objectContaining({ method: "GET", signal }),
  );
});
