import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-08T00:00:00Z";
const baseRow = {
  id: "runtime-root", mount: "/", fs: "", observedAt: "0001-01-01T00:00:00Z",
  source: "statfs", scope: "runtime_filesystem", availability: "unavailable",
  percent: null, totalBytes: null, usedBytes: null, freeBytes: null,
  reservedBytes: null, alarmPercent: 85, revision: 2, alarmExceeded: null,
};
const baseView = {
  instance: "local-api", availability: "unavailable", stale: false,
  observedAt: null, checkedAt: at, total: 1, page: 1, pageSize: 20,
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["normal fallback", {}, {}, true],
  ["registered targets may be empty", { total: 0, storage: [] }, {}, true],
  ["wrapper cannot be available", { availability: "available" }, {}, false],
  ["wrapper cannot be stale", { stale: true }, {}, false],
  ["rows cannot claim a measurement", {}, {
    availability: "available", percent: 50,
    totalBytes: "2", usedBytes: "1", freeBytes: "1", reservedBytes: "0",
  }, false],
  ["fallback cannot carry a total", {}, { totalBytes: "1" }, false],
  ["sampled unavailable historical counters permitted", { observedAt: at, stale: true }, {
    observedAt: at, totalBytes: "2",
  }, true],
] as const)("%s", async (_label, page, row, accepted) => {
  const body = { ...baseView, storage: [{ ...baseRow, ...row }], ...page };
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
