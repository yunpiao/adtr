import { afterEach, expect, it, vi } from "vitest";
import { systemAPI, type HistoryInput } from "./system-api";

type Gap = readonly [number, number];
const base: HistoryInput = {
  instance: "local-api", graphType: "cpu_basic", startTime: 0, endTime: 100,
};
afterEach(() => vi.unstubAllGlobals());

async function read(query: HistoryInput, points: readonly number[], gaps: readonly Gap[], status = 200, interval = 15) {
  const signal = new AbortController().signal;
  const stat = points.length ? 1 : null;
  const fetcher = vi.fn(async () => Response.json(status === 200 ? {
    instance: query.instance, graphType: query.graphType, sampleIntervalSeconds: interval,
    availableSince: null, gaps: gaps.map(([startTime, endTime]) => ({ startTime, endTime })),
    info: [{ mode: query.graphType, data: {
      timestamp: points, value: points.map(() => "1"),
      dataStatistics: { min: stat, max: stat, avg: stat, current: stat },
    } }],
  } : { error: "forbidden" }, { status }));
  vi.stubGlobal("fetch", fetcher);
  try {
    return await systemAPI.history(query, signal);
  } finally {
    const path = "/api/system/resources/history?" + new URLSearchParams({
      instance: query.instance, graphType: query.graphType,
      startTime: String(query.startTime), endTime: String(query.endTime),
      ...(query.storageId ? { storageId: query.storageId } : {}),
    });
    expect(fetcher).toHaveBeenCalledWith(path, expect.objectContaining({ method: "GET", signal }));
  }
}

it.each([
  ["empty covers the whole window", 100, [], [[0, 100]], true],
  ["empty must not omit the gap", 100, [], [], false],
  ["empty gap endpoints match", 100, [], [[0, 99]], false],
  ["initial 15 and final 16 fit cadence", 47, [15, 31], [], true],
  ["initial 16 is a gap; interior 16 and final 16 are not", 48, [16, 32], [[0, 16]], true],
  ["middle 17 creates a gap", 48, [15, 32], [[30, 32]], true],
  ["middle gap starts one cadence later", 48, [15, 32], [[15, 32]], false],
  ["final 17 creates a gap", 48, [15, 31], [[46, 48]], true],
  ["middle and trailing overshoot", 100, [16, 40], [[0, 16], [31, 40], [55, 100]], true],
  ["out of order gaps do not match", 100, [16, 40], [[31, 40], [0, 16], [55, 100]], false],
  ["duplicate gaps do not match", 100, [16, 40], [[0, 16], [31, 40], [55, 100], [55, 100]], false],
  ["duplicate seconds remain valid", 32, [0, 0, 16, 16], [], true],
  ["another interval selects its own jitter threshold", 26, [10, 15], [[0, 10], [20, 26]], true, 5],
] as const)("%s", async (_label, endTime, points, gaps, accepted, interval?: number) => {
  const result = read({ ...base, endTime }, points, gaps, 200, interval);
  if (accepted) expect((await result).gaps).toEqual(gaps.map(([startTime, endTime]) => ({ startTime, endTime })));
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});
it.each(["ram_basic", "container_ram", "disk_usage"] as const)("checks gaps for %s too", async graphType => {
  const query: HistoryInput = { ...base, graphType, ...(graphType === "disk_usage" ? { storageId: "disk-test" } : {}) };
  await expect(read(query, [], [])).rejects.toMatchObject({ code: "invalid_response" });
});
it.each([401, 403, 404, 503])("retains HTTP %s before gap projection checks", async status => {
  await expect(read(base, [], [], status)).rejects.toMatchObject({ status });
});
