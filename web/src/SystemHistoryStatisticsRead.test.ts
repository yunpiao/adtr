import { afterEach, expect, it, vi } from "vitest";
import { systemAPI, type HistoryInput } from "./system-api";

const query: HistoryInput = {
  instance: "local-api",
  graphType: "cpu_basic",
  startTime: 1760000000,
  endTime: 1760000090,
};
function payload(input = query, points = [0.1, 0.2, 0.3]) {
  const last = input.startTime + (points.length - 1) * 15;
  return {
    instance: input.instance,
    graphType: input.graphType,
    info: [{
      mode: input.graphType,
      data: {
        timestamp: points.map((_, i) => input.startTime + i * 15),
        value: points.map(String),
        dataStatistics: {
          min: points.length ? Math.min(...points) : null,
          max: points.length ? Math.max(...points) : null,
          avg: points.length ? points.reduce((sum, n) => sum + n, 0) / points.length : null,
          current: points.at(-1) ?? null,
        },
      },
    }],
    gaps: points.length
      ? (input.endTime - last > 16 ? [{ startTime: last + 15, endTime: input.endTime }] : [])
      : [{ startTime: input.startTime, endTime: input.endTime }],
    availableSince: null,
    sampleIntervalSeconds: 15,
  };
}
afterEach(() => vi.unstubAllGlobals());
async function read(input: HistoryInput, value: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(value, { status }));
  vi.stubGlobal("fetch", fetcher);
  try {
    return await systemAPI.history(input, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledWith(
      `/api/system/resources/history?instance=${input.instance}&graphType=${input.graphType}&startTime=${input.startTime}&endTime=${input.endTime}`,
      expect.objectContaining({ method: "GET", signal }),
    );
  }
}
it("keeps the server's exact decimal samples and ordered float64 average", async () => {
  const v = payload();
  await expect(read(query, v)).resolves.toEqual(v);
});
it("keeps null summary fields on empty history", async () => {
  const v = payload(query, []);
  await expect(read(query, v)).resolves.toEqual(v);
});
it("preserves container pressure above 100 percent", async () => {
  const input: HistoryInput = { ...query, graphType: "container_ram" };
  const v = payload(input, [125.5, 130.125]);
  await expect(read(input, v)).resolves.toEqual(v);
});
for (const [field, wrong] of [
  ["min", 0.12],
  ["max", 0.28],
  ["avg", 0.21],
  ["current", 0.2],
] as const) {
  it(`rejects in-range but contradictory ${field}`, async () => {
    const v = payload();
    v.info[0].data.dataStatistics[field] = wrong;
    await expect(read(query, v)).rejects.toMatchObject({ code: "invalid_response" });
  });
}
it("preserves HTTP denials", async () => {
  await expect(read(query, { error: "forbidden" }, 403)).rejects.toMatchObject({
    code: "forbidden", status: 403,
  });
});
