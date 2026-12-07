import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-07T00:00:00Z";
const metric = {
  id: "runtime-root", mount: "/", fs: "", observedAt: at, source: "statfs",
  scope: "runtime_filesystem", availability: "unavailable", percent: null,
  totalBytes: null, usedBytes: null, freeBytes: null, reservedBytes: null,
};
const view = (row: Record<string, unknown>) => ({
  instance: "local-api", availability: "unavailable", stale: true,
  observedAt: at, checkedAt: at, page: 1, pageSize: 20, total: 1,
  storage: [{ ...row, alarmPercent: 85, revision: 0, alarmExceeded: null }],
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["null counters", {}, true],
  ["legacy counters in uint64 range", { totalBytes: "18446744073709551615", freeBytes: "0" }, true],
  ["excess total", { totalBytes: "18446744073709551616" }, false],
  ["excess used", { usedBytes: "18446744073709551616" }, false],
  ["excess free", { freeBytes: "18446744073709551616" }, false],
  ["excess reserved", { reservedBytes: "18446744073709551616" }, false],
  ["very long count", { totalBytes: "1".repeat(2048) }, false],
  ["unmeasured percent", { percent: 0 }, false],
] as const)("%s", async (_label, patch, accepted) => {
  const body = view({ ...metric, ...patch });
  const fetcher = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = systemAPI.storage(1, 20, signal);
  if (accepted) await expect(result).resolves.toEqual(body);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/storage?instance=local-api&page=1&pageSize=20",
    expect.objectContaining({ method: "GET", signal }),
  );
});
