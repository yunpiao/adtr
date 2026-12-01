import { afterEach, describe, expect, it, vi } from "vitest";
import { taskAPI, type Task } from "./task-api";

const task: Task = {
  taskUUID: "synthetic-task-1",
  taskName: "infrastructure.health",
  domainId: "platform",
  payloadVersion: 1,
  state: "succeeded",
  sourceState: "succeeded",
  error: "",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:01Z",
  attempt: 1,
  maxAttempts: 1,
  progress: 100,
  resultVersion: 1,
  result: null,
  cursor: null,
  parentTaskUUID: "",
  terminalAt: "2026-12-01T00:00:01Z",
  archived: false,
  visibilityVersion: 0,
};
const response = (tasks: Task[]) => ({
  page: {
    pageIdx: 1,
    pageSize: 20,
    total: tasks.length,
    totalPage: tasks.length ? 1 : 0,
  },
  tasks,
  exhausted: true,
});

const query =
  "taskName=infrastructure%2Ehealth&domainId=platform&state=succeeded";
const mismatches: [string, Partial<Task>][] = [
  ["kind", { taskName: "domain.directory_read" }],
  ["domain", { domainId: "other" }],
  ["execution state", { state: "failed", sourceState: "succeeded" }],
];

afterEach(() => vi.unstubAllGlobals());

describe("task queue response filters", () => {
  it.each(mismatches)("rejects a mismatched %s", async (_, patch) => {
    const mixed = response([
      task,
      { ...task, ...patch, taskUUID: "synthetic-task-2" },
    ]);
    const fetcher = vi.fn(async () => Response.json(mixed));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;

    await expect(taskAPI.list(query, signal)).rejects.toMatchObject({
      code: "invalid_response",
    });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/tasks?" + query,
      expect.objectContaining({ method: "GET", signal }),
    );
  });

  it("preserves matching and empty pages", async () => {
    const match = response([task]);
    const empty = response([]);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(match))
        .mockResolvedValueOnce(Response.json(empty)),
    );
    const signal = new AbortController().signal;
    await expect(taskAPI.list(query, signal)).resolves.toEqual(match);
    await expect(taskAPI.list(query, signal)).resolves.toEqual(empty);
  });
});
