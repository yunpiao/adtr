import { afterEach, describe, expect, it, vi } from "vitest";
import { logAPI } from "./operational-log-api";

const startedAt = "2026-12-05T13:00:00Z";
const observedAt = "2026-12-05T13:00:01Z";
const older = "2026-12-05T13:00:02.000001Z";
const newer = "2026-12-05T13:00:02.000002Z";
const report = (id: number, reportedAt = newer) => ({
  processId: "00000000-0000-4000-8000-" + id.toString(16).padStart(12, "0"),
  module: "api", startedAt, observedAt, reportedAt, accepted: 0,
  acknowledged: 0, rejected: 0, queueFull: 0, writeFailures: 0,
  unacknowledged: 0, abandoned: 0, acceptanceStopped: false,
  evidence: "incomplete_process_observation",
});
const full = () => Array.from({ length: 100 }, (_, i) => report(i + 1));
const data = (reports: ReturnType<typeof report>[], reportsTruncated: boolean) => ({
  modules: ["api", "worker"].map(module => ({
    module, registered: true, firstRecordedAt: null, lastRecordedAt: null,
    recordedCount: 0,
  })),
  coverage: { mode: "best_effort", gapsPossible: true, journalCreatedAt: startedAt, firstRecordedAt: null },
  reports, reportsTruncated,
});
function get(payload: unknown, status = 200, actor = "1") {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload, {
    status, headers: { "X-ADTR-User-ID": actor },
  }));
  vi.stubGlobal("fetch", fetcher);
  const pending = logAPI.sources(signal, 1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/logs/sources", expect.objectContaining({ method: "GET", signal }),
  );
  return pending;
}

afterEach(() => vi.unstubAllGlobals());

describe("bounded operational-log recorder evidence", () => {
  it.each([
    data([], false),
    data(full(), true),
    data(full(), false),
    data([report(3), report(4), report(1, older)], false),
  ])("retains ordered complete or capped reports without sorting", async payload => {
    await expect(get(payload)).resolves.toEqual(payload);
  });

  it.each([
    data([], true),
    data([report(1)], true),
    data([report(1, older), report(2)], false),
    data([report(2), report(1)], false),
    data([report(2, "2026-12-05T13:00:02.12Z"), report(1, "2026-12-05T13:00:02.120000Z")], false),
    data([...full(), report(101)], true),
    data([report(1), report(1, older)], false),
  ])("rejects an inconsistent report window", async payload => {
    await expect(get(payload)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("checks actor and HTTP denial before report metadata", async () => {
    await expect(get(data([], true), 200, "2")).rejects.toMatchObject({
      code: "unauthenticated", status: 401,
    });
    await expect(get({ error: "forbidden" }, 403)).rejects.toMatchObject({
      code: "forbidden", status: 403,
    });
  });
});
