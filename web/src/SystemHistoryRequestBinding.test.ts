import { afterEach, expect, it, vi } from "vitest";
import { systemAPI, type HistoryInput } from "./system-api";

const original: HistoryInput = {
  instance: "local-api",
  graphType: "disk_usage",
  startTime: 100,
  endTime: 200,
  storageId: "rootfs",
};
const later: HistoryInput = {
  instance: "different",
  graphType: "container_ram",
  startTime: 300,
  endTime: 400,
  storageId: "changed",
};
const series = (query: HistoryInput, sample: number) => ({
  instance: query.instance,
  graphType: query.graphType,
  info: [
    {
      mode: query.graphType,
      data: {
        timestamp: [sample],
        value: ["42"],
        dataStatistics: { max: 42, min: 42, avg: 42, current: 42 },
      },
    },
  ],
  gaps: [
    ...(sample - query.startTime > 15 ? [{ startTime: query.startTime, endTime: sample }] : []),
    ...(query.endTime - sample > 16 ? [{ startTime: sample + 15, endTime: query.endTime }] : []),
  ],
  availableSince: null,
  sampleIntervalSeconds: 15,
});
afterEach(() => vi.unstubAllGlobals());

function pending() {
  let complete!: (response: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const input = { ...original };
  const signal = new AbortController().signal;
  const result = systemAPI.history(input, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/resources/history?instance=local-api&graphType=disk_usage&startTime=100&endTime=200&storageId=rootfs",
    expect.objectContaining({ method: "GET", signal }),
  );
  return { input, result, complete };
}

it("accepts the original series after the caller edits its input", async () => {
  const { input, result, complete } = pending();
  Object.assign(input, later);
  const value = series(original, 150);
  complete(Response.json(value));
  await expect(result).resolves.toEqual(value);
});

it("rejects a series matching only the later, unsent input", async () => {
  const { input, result, complete } = pending();
  Object.assign(input, later);
  complete(Response.json(series(later, 350)));
  await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it("checks the original half-open time range after a time-only update", async () => {
  const { input, result, complete } = pending();
  input.endTime = 201;
  complete(Response.json(series(original, 200)));
  await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it("preserves authoritative forbidden responses even after input changes", async () => {
  const { input, result, complete } = pending();
  Object.assign(input, later);
  complete(Response.json({ error: "forbidden" }, { status: 403 }));
  await expect(result).rejects.toMatchObject({
    code: "forbidden",
    status: 403,
  });
});

it("accepts the lower boundary and rejects an unchanged out-of-range response", async () => {
  const valid = pending();
  const value = series(original, 100);
  valid.complete(Response.json(value));
  await expect(valid.result).resolves.toEqual(value);

  const invalid = pending();
  invalid.complete(Response.json(series(original, 99)));
  await expect(invalid.result).rejects.toMatchObject({ code: "invalid_response" });
});
