import { afterEach, expect, it, vi } from "vitest";
import { systemAPI, type Current } from "./system-api";

const at = "2026-12-01T00:00:00.123456789Z";
function current(snapshotAt = at, containerAt: string | null = at): Current {
  const meta = {
    observedAt: snapshotAt,
    source: "synthetic",
    scope: "kernel_visible",
    availability: "available" as const,
  };
  return {
    instance: "local-api",
    availability: "available",
    stale: false,
    availableSince: null,
    checkedAt: at,
    snapshot: {
      instance: "local-api",
      observedAt: snapshotAt,
      cpu: { ...meta, percent: 2 },
      memory: { ...meta, percent: 50, totalBytes: "2", usedBytes: "1", availableBytes: "1" },
      ...(containerAt === null ? {} : {
        containerMemory: {
          ...meta,
          observedAt: containerAt,
          source: "cgroup_v2",
          scope: "runtime_cgroup",
          hierarchy: "visible" as const,
          limitState: "finite" as const,
          usageBytes: "1",
          limitBytes: "2",
          percent: 50,
        },
      }),
      uptime: { ...meta, seconds: 10 },
      load: { ...meta, values: { one: 1, five: 1, fifteen: 1 } },
      storage: [],
    },
  };
}
function read(value: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(value, { status }));
  vi.stubGlobal("fetch", fetcher);
  const { signal } = new AbortController();
  const result = systemAPI.current(signal);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/resources/current?instance=local-api",
    expect.objectContaining({ method: "GET", signal }),
  );
  return result;
}
afterEach(() => vi.unstubAllGlobals());

it.each([
  [at, "2026-12-01T00:00:00.123456790Z"],
  [at, "2026-12-01T09:00:00.123456788+09:00"],
  ["2026-04-31T00:00:00.123Z", "2026-05-01T00:00:00.123Z"],
  ["2026-12-01T00:00:00", "2026-12-01T00:00:00"],
])("rejects mismatched or noncanonical timestamps %s and %s", async (a, b) => {
  await expect(read(current(a, b))).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([
  [at, "2026-12-01T09:00:00.123456789+09:00"],
  ["2026-12-01T00:00:00.12Z", "2026-12-01T00:00:00.120000000Z"],
  ["2026-12-01T00:00:00Z", "2026-11-30T19:00:00.0-05:00"],
  [at, null],
])("preserves compatible timestamp representation and optional container %s", async (a, b) => {
  const value = current(a, b);
  await expect(read(value)).resolves.toEqual(value);
});

it("keeps authoritative read errors", async () => {
  await expect(read({ error: "forbidden" }, 403)).rejects.toMatchObject({ code: "forbidden", status: 403 });
});
