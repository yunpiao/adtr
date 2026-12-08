import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const checkedAt = "2026-12-09T00:00:30Z";
const earlier = "2026-12-09T00:00:29.000000004Z";
const latest = "2026-12-09T00:00:29.000000005Z";
const equivalent = "2026-12-09T09:00:29.000000005+09:00";
const cycle = (offset: string, cycle: string) => ({
  workerId: "worker-1", cycle, status: "success", evidence: "completed_cycle",
  availability: "available", lastActivityAt: offset, lastSuccessAt: offset,
});
const rows = [cycle(latest, "queue"), cycle(earlier, "recovery")];
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["available latest", "available", rows, "healthy", latest, true],
  ["offset alias is equal", "available", rows, "healthy", equivalent, true],
  ["earliest is not latest even within one millisecond", "available", rows, "healthy", earlier, false],
  ["null loses real evidence", "available", rows, "healthy", null, false],
  ["available cannot be unhealthy", "available", rows, "unhealthy", latest, false],
  ["incomplete activity reports unhealthy", "unavailable", [rows[0]], "unhealthy", latest, true],
  ["incomplete activity cannot be healthy", "unavailable", [rows[0]], "healthy", latest, false],
  ["no activity reports unknown", "unavailable", [], "unknown", null, true],
  ["no activity cannot report unhealthy", "unavailable", [], "unhealthy", null, false],
  ["no activity cannot carry an observation", "unavailable", [], "unknown", latest, false],
] as const)("%s", async (_name, availability, cycles, status, observedAt, accepted) => {
  const worker = { availability, cycles, checkedAt, staleAfterSeconds: 15 };
  const dependency = {
    id: "worker", name: "ADTR worker", type: "service", status,
    reason: "test_evidence", source: "worker_cycle_activity",
    scope: "configured_dependency", checkedAt, observedAt,
  };
  const report = { result: status === "healthy" ? "healthy" : "degraded",
    checkedAt, worker, dependencies: [dependency] };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(report)));
  const signal = new AbortController().signal;
  for (const read of [() => systemAPI.health(signal), () => systemAPI.services("service", signal)]) {
    const pending = read();
    if (accepted) await expect(pending).resolves.toEqual(report);
    else await expect(pending).rejects.toMatchObject({ code: "invalid_response" });
  }
  const filtered = { ...report, result: "healthy", dependencies: [] };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(filtered)));
  await expect(systemAPI.services("port", signal)).resolves.toEqual(filtered);
});
