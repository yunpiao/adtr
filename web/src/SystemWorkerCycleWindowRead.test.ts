import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const checkedAt = "2026-12-09T00:00:30.000000005Z";
const start = "2026-12-09T00:00:15.000000005Z";
const justEarly = "2026-12-09T00:00:15.000000004Z";
const future = "2026-12-09T00:00:30.000000006Z";
const reportAt = "2026-12-09T00:00:00Z";
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["no persisted activity cannot support progress", "progress", null, "unavailable", false],
  ["no persisted activity cannot support failure", "failure", null, "unavailable", false],
  ["equal check time is fresh", "progress", checkedAt, "available", true],
  ["fresh is not unavailable", "progress", checkedAt, "unavailable", false],
  ["threshold is inclusive", "success", start, "available", true],
  ["just beyond threshold is stale", "success", justEarly, "unavailable", true],
  ["one nanosecond over threshold is not available", "success", justEarly, "available", false],
  ["one nanosecond future is not available", "progress", future, "available", false],
  ["future row can be reported unavailable", "progress", future, "unavailable", true],
  ["same instant represented as offset", "progress", "2026-12-09T09:00:15.000000005+09:00", "available", true],
  ["failure is unavailable even when fresh", "failure", checkedAt, "unavailable", true],
  ["unsupported is not an emitted cycle state", "progress", checkedAt, "unsupported", false],
] as const)("%s", async (_label, status, lastActivityAt, availability, accepted) => {
  const row = {
    workerId: "worker-1", cycle: "queue", status, lastActivityAt, availability,
    // A different last-success time is not tied to this activity for progress/failure.
    lastSuccessAt: status === "success" ? lastActivityAt : future,
    evidence: status === "progress" ? "executor_lease_or_checkpoint" : "completed_cycle",
  };
  const report = {
    result: "healthy", checkedAt: reportAt, dependencies: [],
    worker: { checkedAt, availability: "unavailable", staleAfterSeconds: 15, cycles: [row] },
  };
  const fetcher = vi.fn(async () => Response.json(report));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  for (const path of ["/api/system/health", "/api/system/services?type=port"]) {
    const response = path.endsWith("/health") ? systemAPI.health(signal) : systemAPI.services("port", signal);
    if (accepted) await expect(response).resolves.toEqual(report);
    else await expect(response).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledWith(path, expect.objectContaining({ method: "GET", signal }));
  }
});
