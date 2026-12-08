import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const checkedAt = "2026-12-08T18:45:00.000000005Z";
const boundary = "2026-12-08T18:44:45.000000005Z";
const stale = "2026-12-08T18:44:45.000000004Z";
const future = "2026-12-08T18:45:00.000000006Z";
const row = (cycle: string, workerId = "w1") => ({
  workerId, cycle, status: "success", availability: "available",
  evidence: "completed_cycle", lastActivityAt: checkedAt, lastSuccessAt: checkedAt,
});
const pair = [row("queue"), row("recovery")];
const trio = [...pair, row("scheduler")];
const failure = (lastActivityAt: string) => ({
  ...row("queue", "w2"), status: "failure", availability: "unavailable",
  lastActivityAt, lastSuccessAt: null,
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["empty cannot be available", [], "available", false],
  ["unsupported is not a Worker status", [], "unsupported", false],
  ["different processes cannot supply complementary cycles", [row("queue"), row("recovery", "w2")], "available", false],
  ["same-worker pair can be available without scheduler", pair, "available", true],
  ["same-worker pair can be unavailable when scheduler is required", pair, "unavailable", true],
  ["complete trio is available regardless of schema", trio, "available", true],
  ["complete trio cannot be unavailable without active failure", trio, "unavailable", false],
  ["fresh failure even on another process overrides the trio", [...trio, failure(boundary)], "available", false],
  ["the failure at the inclusive boundary degrades the trio", [...trio, failure(boundary)], "unavailable", true],
  ["the failure one nanosecond outside the window does not degrade the trio", [...trio, failure(stale)], "available", true],
  ["future failure does not degrade the trio", [...trio, failure(future)], "available", true],
] as const)("%s", async (_label, cycles, availability, accepted) => {
  const report = {
    result: "healthy", checkedAt, dependencies: [],
    worker: { availability, checkedAt, staleAfterSeconds: 15, cycles },
  };
  const fetcher = vi.fn(async () => Response.json(report));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  for (const [path, read] of [
    ["/api/system/health", () => systemAPI.health(signal)],
    ["/api/system/services?type=engine", () => systemAPI.services("engine", signal)],
  ] as const) {
    if (accepted) await expect(read()).resolves.toEqual(report);
    else await expect(read()).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledWith(path, expect.objectContaining({ method: "GET", signal }));
  }
});
