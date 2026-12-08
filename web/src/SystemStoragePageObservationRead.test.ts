import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-08T00:00:00.000000009Z";
const disk = (observedAt: string, sampled: boolean) => ({
  id: "runtime-root", mount: "/", fs: "", observedAt, source: "statfs",
  scope: "runtime_filesystem", availability: sampled ? "available" : "unavailable",
  percent: sampled ? 50 : null, totalBytes: sampled ? "2" : null,
  usedBytes: sampled ? "1" : null, freeBytes: sampled ? "1" : null,
  reservedBytes: sampled ? "0" : null, alarmPercent: 85,
  revision: 0, alarmExceeded: null,
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["same sample", at, at, true, true],
  ["same instant written with offset", at, "2026-12-08T01:00:00.000000009+01:00", true, true],
  ["same unavailable sample", at, at, false, true],
  ["other nanosecond", at, "2026-12-08T00:00:00.000000008Z", true, false],
  ["other unavailable sample", at, "2026-12-07T23:00:00Z", false, false],
  ["no snapshot", null, "0001-01-01T00:00:00Z", false, true],
] as const)("%s", async (_label, observedAt, rowTime, sampled, accepted) => {
  const body = {
    instance: "local-api", checkedAt: at, observedAt,
    availability: "unavailable", stale: observedAt !== null,
    total: 1, page: 1, pageSize: 20, storage: [disk(rowTime, sampled)],
  };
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
