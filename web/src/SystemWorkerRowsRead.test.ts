import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const checkedAt = "2026-12-03T03:44:58Z";
const cycle = (workerId: string, name = "queue") => ({
  workerId,
  cycle: name,
  status: "success",
  evidence: "completed_cycle",
  lastActivityAt: checkedAt,
  lastSuccessAt: checkedAt,
  availability: "available",
});
const health = (cycles: ReturnType<typeof cycle>[]) => ({
  result: "healthy",
  checkedAt,
  dependencies: [],
  worker: { availability: cycles.length ? "available" : "unavailable", checkedAt, cycles, staleAfterSeconds: 90 },
});
const signal = () => new AbortController().signal;
const read = async (rows: ReturnType<typeof cycle>[]) => {
  const fixture = health(rows);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(fixture)));
  return systemAPI.health(signal());
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["same tuple with different status", [cycle("worker-1"), { ...cycle("worker-1"), status: "failure" }]],
  ["empty worker identifier", [cycle("")]],
  ["whitespace-only worker identifier", [cycle("   ")]],
  ["33 distinct worker IDs", Array.from({ length: 33 }, (_, i) => cycle(`worker-${i}`))],
] as const)("rejects a worker result with %s", async (_name, rows) => {
  await expect(read([...rows])).rejects.toMatchObject({ code: "invalid_response" });
});

it("preserves 32 distinct worker IDs, all three cycles and exact returned order", async () => {
  const rows = Array.from({ length: 32 }, (_, i) =>
    ["queue", "recovery", "scheduler"].map((name) => cycle(`worker-${i}`, name)),
  ).flat();
  await expect(read(rows)).resolves.toEqual(health(rows));
});

it("keeps separate workers with the same cycle and an empty worker result", async () => {
  const rows = [cycle("worker-b"), cycle("worker-a"), cycle("worker-a", "recovery")];
  await expect(read(rows)).resolves.toEqual(health(rows));
  await expect(read([])).resolves.toEqual(health([]));
});

it("rejects duplicate worker rows on the filtered services endpoint too", async () => {
  const duplicate = cycle("worker-1");
  const fetcher = vi.fn(async () => Response.json(health([duplicate, duplicate])));
  vi.stubGlobal("fetch", fetcher);
  const current = signal();
  await expect(systemAPI.services("port", current)).rejects.toMatchObject({
    code: "invalid_response",
  });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/services?type=port",
    expect.objectContaining({ method: "GET", signal: current }),
  );
});

it("does not replace denied HTTP status with a worker shape error", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("denied", { status: 403 })));
  await expect(systemAPI.health(signal())).rejects.toMatchObject({ status: 403 });
});
