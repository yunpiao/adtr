import { afterEach, expect, it, vi } from "vitest";
import { taskAPI, type TaskState } from "./task-api";

const id = "synthetic";
const signal = new AbortController().signal;
const at = "2026-10-07T00:00:00Z";
const projection = [
  ["queued", "PENDING"],
  ["running", "STARTED"],
  ["retry_wait", "RETRY"],
  ["cancel_requested", "STARTED"],
  ["succeeded", "SUCCESS"],
  ["failed", "FAILURE"],
  ["partial_failed", "FAILURE"],
  ["dead_letter", "FAILURE"],
  ["cancelled", "REVOKED"],
] as const;
afterEach(() => vi.unstubAllGlobals());
async function verify(state: TaskState, sourceState: unknown, valid: boolean) {
  const task = {
    taskUUID: id, state, sourceState, taskName: "infrastructure.health",
    domainId: "platform", payloadVersion: 1, error: "", createdAt: at, updatedAt: at,
    attempt: 1, maxAttempts: 3, progress: 0, resultVersion: 0,
    result: null, cursor: null, parentTaskUUID: "", terminalAt: null,
    archived: false, visibilityVersion: 0,
  };
  const page = { tasks: [task], page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 }, exhausted: true };
  const detail = { task, events: [] };
  const fetcher = vi.fn(async (url: string) => Response.json(url.includes("/detail?") ? detail : page));
  vi.stubGlobal("fetch", fetcher);
  for (const [read, value] of [
    [() => taskAPI.list("", signal), page],
    [() => taskAPI.detail(id, signal), detail],
  ] as const) {
    if (valid) await expect(read()).resolves.toEqual(value);
    else await expect(read()).rejects.toMatchObject({ code: "invalid_response" });
  }
  expect(fetcher).toHaveBeenCalledTimes(2);
  for (const url of ["/api/tasks?", "/api/tasks/detail?taskUUID=synthetic"])
    expect(fetcher).toHaveBeenCalledWith(url, expect.objectContaining({ method: "GET", signal }));
}
it.each(projection)("accepts the source projection for %s", async (state, code) => {
  await verify(state, code, true);
});
it.each(projection)("rejects contradictory source projections for %s", async (state, code) => {
  await verify(state, code === "PENDING" ? "SUCCESS" : "PENDING", false);
});
it.each([["empty", ""], ["lowercase", "pending"], ["unknown", "UNKNOWN"], ["null", null]] as const)(
  "rejects %s source state",
  async (_label, code) => { await verify("queued", code, false); },
);
