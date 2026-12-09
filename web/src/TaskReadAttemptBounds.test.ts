import { afterEach, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const at = "2026-12-07T00:00:00Z";
const id = "fixture-task";
const row = { taskUUID: id, taskName: "system.health-check", domainId: "", payloadVersion: 1,
  state: "queued", sourceState: "PENDING", error: "", createdAt: at, updatedAt: at,
  progress: 0, resultVersion: 0, result: {}, cursor: {}, parentTaskUUID: "",
  terminalAt: null, archived: false, visibilityVersion: 0,
};
afterEach(() => vi.unstubAllGlobals());

for (const endpoint of ["list", "detail"] as const) {
  it.each([
    ["zero before starting", 0, 1, true],
    ["positive within limit", 2, 5, true],
    ["exact per-row limit", 3, 3, true],
    ["attempt limit exceeded", 2, 1, false],
    ["maximum higher than storage limit", 0, 6, false],
    ["negative attempt", -1, 1, false],
    ["fractional attempt", 0.5, 1, false],
    ["missing valid maximum", 0, 0, false],
  ] as const)(endpoint + " %s", async (_label, attempt, maxAttempts, accepted) => {
    const task = { ...row, attempt, maxAttempts };
    const body = endpoint === "list"
      ? { tasks: [task], page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 }, exhausted: true }
      : { task, events: [] };
    const fetcher = vi.fn(async () => Response.json(body));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const result = endpoint === "list" ? taskAPI.list("", signal) : taskAPI.detail(id, signal);
    if (accepted) await expect(result).resolves.toEqual(body);
    else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledWith(endpoint === "list" ? "/api/tasks?" : "/api/tasks/detail?taskUUID=" + id, expect.objectContaining({ method: "GET", signal }));
  });
}
