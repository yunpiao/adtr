import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2024-02-29T04:35:00.123456789+09:00";
const health = () => ({
  result: "healthy",
  checkedAt: "2024-02-28T19:35:00.123456789Z",
  dependencies: [{
    id: "postgresql",
    name: "PostgreSQL",
    type: "port",
    status: "healthy",
    reason: "protocol_and_schema_verified",
    source: "postgresql_protocol",
    scope: "configured_dependency",
    checkedAt: at,
    observedAt: null as string | null,
  }],
  worker: {
    availability: "unavailable",
    checkedAt: "2024-02-29T04:35:01.000+09:00",
    staleAfterSeconds: 90,
    cycles: [{
      workerId: "worker-a",
      cycle: "queue",
      status: "progress",
      evidence: "executor_lease_or_checkpoint",
      availability: "available",
      lastActivityAt: "2024-02-29T04:34:59.123456+09:00" as string | null,
      lastSuccessAt: null as string | null,
    }],
  },
});
afterEach(() => vi.unstubAllGlobals());

it("preserves valid offsets, fractional UTC precision and explicit nulls in both diagnostic reads", async () => {
  const v = health(), signal = new AbortController().signal;
  const f = vi.fn(async () => Response.json(v));
  vi.stubGlobal("fetch", f);
  await expect(systemAPI.health(signal)).resolves.toEqual(v);
  await expect(systemAPI.services("port", signal)).resolves.toEqual(v);
  expect(f).toHaveBeenCalledWith("/api/system/health", expect.objectContaining({ method: "GET", signal }));
  expect(f).toHaveBeenCalledWith("/api/system/services?type=port", expect.objectContaining({ method: "GET", signal }));
});

type Report = ReturnType<typeof health>;
const malformed: [string, (v: Report) => void][] = [
  ["non-leap February 29", v => { v.checkedAt = "2026-02-29T12:00:00Z"; }],
  ["local time without offset", v => { v.worker.checkedAt = "2024-02-29T00:00:00"; }],
  ["rolled over dependency time", v => { v.dependencies[0].checkedAt = "2024-04-31T18:00:00+09:00"; }],
  ["non-timestamp dependency observation", v => { v.dependencies[0].observedAt = "2024-02-29"; }],
  ["24:00 cycle start", v => { v.worker.cycles[0].lastActivityAt = "2024-02-29T24:00:00Z"; }],
  ["overprecision cycle success", v => { v.worker.cycles[0].lastSuccessAt = "2024-02-29T23:59:59.1234567890Z"; }],
  ["invalid offset", v => { v.worker.checkedAt = "2024-02-29T00:00:00+24:00"; }],
];
for (const [name, alter] of malformed) {
  it(`rejects ${name} without normalizing the evidence`, async () => {
    const v = health();
    alter(v);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(v)));
    const signal = new AbortController().signal;
    await expect(systemAPI.services("port", signal)).rejects.toMatchObject({ code: "invalid_response" });
    await expect(systemAPI.health(signal)).rejects.toMatchObject({ code: "invalid_response" });
  });
}

it("keeps the HTTP denial even when the response body is not JSON", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("denied", { status: 403 })));
  await expect(systemAPI.health(new AbortController().signal)).rejects.toMatchObject({ code: "forbidden", status: 403 });
});

it.each([
  "2024-02-28T19:35:00.123456788Z",
  "2024-02-28T19:35:01.123456789Z",
])("rejects a dependency checkedAt outside the report instant: %s", async (checkedAt) => {
  const v = health(), signal = new AbortController().signal;
  v.dependencies[0].checkedAt = checkedAt;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(v)));
  await expect(systemAPI.health(signal)).rejects.toMatchObject({ code: "invalid_response" });
  await expect(systemAPI.services("port", signal)).rejects.toMatchObject({ code: "invalid_response" });
});

it("keeps historical observation times distinct from the report clock", async () => {
  const v = health(), signal = new AbortController().signal;
  v.checkedAt = "2024-02-28T19:35:00.123Z";
  v.dependencies[0].checkedAt = "2024-02-29T04:35:00.123000000+09:00";
  v.dependencies[0].observedAt = "2024-02-28T19:34:58.000000123Z";
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(v)));
  await expect(systemAPI.health(signal)).resolves.toEqual(v);
});
