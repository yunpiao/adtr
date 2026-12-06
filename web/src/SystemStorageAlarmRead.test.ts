import { describe, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const now = "2026-10-07T08:00:00Z";
function fixture() {
  return {
    instance: "local-api", page: 1, pageSize: 20, total: 1,
    availability: "available", observedAt: now, checkedAt: now, stale: false,
    storage: [{
      id: "runtime-root", observedAt: now, source: "statfs",
      scope: "runtime_filesystem", availability: "available", mount: "/", fs: "overlay",
      totalBytes: "100", usedBytes: "85", freeBytes: "15", reservedBytes: "0",
      percent: 85 as number | null, alarmPercent: 85, revision: 2,
      alarmExceeded: true as boolean | null,
    }],
  };
}
type Fixture = ReturnType<typeof fixture>;

async function read(data: Fixture | { error: string }, status = 200) {
  const signal = new AbortController().signal;
  const fetchMock = vi.fn(async () => Response.json(data, { status }));
  vi.stubGlobal("fetch", fetchMock);
  try {
    return await systemAPI.storage(1, 20, signal);
  } finally {
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/system/storage?instance=local-api&page=1&pageSize=20",
      { method: "GET", credentials: "same-origin", redirect: "error", cache: "no-store", headers: {}, signal },
    );
    vi.unstubAllGlobals();
  }
}

describe("system storage alarm reads", () => {
  const unavailableMetric = (v: Fixture) =>
    Object.assign(v.storage[0], { availability: "unavailable", percent: null });
  const cases: [string, (v: Fixture) => void, boolean][] = [
    ["equal threshold is exceeded", () => {}, true],
    ["above threshold is exceeded", v => { Object.assign(v.storage[0], { usedBytes: "99", freeBytes: "1", percent: 99 }); }, true],
    ["below threshold is not exceeded", v => {
      Object.assign(v.storage[0], { totalBytes: "10000", usedBytes: "8499", freeBytes: "1501", percent: 84.99, alarmExceeded: false });
    }, true],
    ["unavailable view has no alarm decision even with a measured row", v => {
      Object.assign(v, { availability: "unavailable", stale: true });
      v.storage[0].alarmExceeded = null;
    }, true],
    ["unavailable metric has no alarm decision", v => {
      unavailableMetric(v);
      v.storage[0].alarmExceeded = null;
    }, true],
    ["rejects false at threshold", v => { v.storage[0].alarmExceeded = false; }, false],
    ["rejects true below threshold", v => { Object.assign(v.storage[0], { usedBytes: "84", freeBytes: "16", percent: 84 }); }, false],
    ["rejects null on an available measurement", v => { v.storage[0].alarmExceeded = null; }, false],
    ["rejects a decision when the view is warming up", v => { v.availability = "warming_up"; }, false],
    ["rejects a decision on an unavailable metric", unavailableMetric, false],
  ];
  for (const [label, modify, valid] of cases)
    it(label, async () => {
      const v = fixture();
      modify(v);
      if (valid) await expect(read(v)).resolves.toEqual(v);
      else await expect(read(v)).rejects.toMatchObject({ code: "invalid_response" });
    });
  it("preserves HTTP denial", async () => {
    await expect(read({ error: "forbidden" }, 403)).rejects.toMatchObject({
      code: "forbidden", status: 403,
    });
  });
});
