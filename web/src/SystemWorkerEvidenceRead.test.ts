import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const checkedAt = "2026-12-04T19:44:58.123456789Z";
const expired = "2026-12-04T19:42:58.123456789Z";
const row = {
  workerId: "worker-1",
  cycle: "queue",
  status: "progress",
  evidence: "executor_lease_or_checkpoint",
  availability: "available",
  lastActivityAt: checkedAt as string | null,
  lastSuccessAt: null as string | null,
};
function mock(overrides: Partial<typeof row>) {
  const report = {
    result: "healthy",
    checkedAt,
    dependencies: [],
    worker: {
      availability: "unavailable",
      checkedAt,
      staleAfterSeconds: 90,
      cycles: [{ ...row, ...overrides }],
    },
  };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(report)));
  return report;
}
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

it.each([
  { evidence: "completed_cycle" },
  { evidence: "" },
  { cycle: "recovery" },
  { cycle: "scheduler" },
  { status: "success" },
  { status: "failure", availability: "unavailable" },
  { status: "failure", evidence: "completed_cycle" },
  { status: "failure", evidence: "completed_cycle", availability: "unsupported" },
])("rejects contradictory Worker evidence: %j", async (overrides) => {
  mock(overrides);
  await expect(systemAPI.health(signal())).rejects.toMatchObject({ code: "invalid_response" });
  await expect(systemAPI.services("port", signal())).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([
  {},
  { availability: "unavailable", lastActivityAt: expired },
  { status: "success", cycle: "recovery", evidence: "completed_cycle", lastSuccessAt: checkedAt },
  { status: "success", cycle: "scheduler", evidence: "completed_cycle", availability: "unavailable", lastActivityAt: expired, lastSuccessAt: expired },
  { status: "failure", evidence: "completed_cycle", availability: "unavailable", lastSuccessAt: "2026-12-04T19:43:01.123456Z" },
])("preserves valid Worker evidence: %j", async (overrides) => {
  const report = mock(overrides);
  await expect(systemAPI.health(signal())).resolves.toEqual(report);
  await expect(systemAPI.services("port", signal())).resolves.toEqual(report);
});

const completedQueue = { status: "success", evidence: "completed_cycle" };

it.each([
  { lastSuccessAt: null },
  { lastActivityAt: null, lastSuccessAt: checkedAt },
  { lastSuccessAt: "2026-12-04T19:44:58.123456788Z" },
  { lastSuccessAt: "2026-12-04T19:44:57.123456789Z" },
])("rejects a completed success with different or missing times: %j", async (overrides) => {
  mock({ ...completedQueue, ...overrides });
  await expect(systemAPI.health(signal())).rejects.toMatchObject({ code: "invalid_response" });
  await expect(systemAPI.services("port", signal())).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([
  { ...completedQueue, lastSuccessAt: "2026-12-05T04:44:58.123456789+09:00" },
  { ...completedQueue, lastActivityAt: "2026-12-04T19:44:58.123Z", lastSuccessAt: "2026-12-04T19:44:58.123000000Z" },
  { ...completedQueue, lastActivityAt: "2026-12-04T19:44:59Z", lastSuccessAt: "2026-12-04T19:44:59Z", availability: "unavailable" },
  { lastSuccessAt: "2026-12-04T19:44:59Z" },
])("preserves same instants and independently recorded past success: %j", async (overrides) => {
  const report = mock(overrides);
  await expect(systemAPI.health(signal())).resolves.toEqual(report);
  await expect(systemAPI.services("port", signal())).resolves.toEqual(report);
});
