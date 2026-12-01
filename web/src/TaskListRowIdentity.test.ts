import { afterEach, expect, it, vi } from "vitest";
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
const view = (tasks: Task[], total = tasks.length) => ({
  page: { pageIdx: 1, pageSize: 2, total, totalPage: Math.ceil(total / 2) },
  tasks,
  exhausted: tasks.length >= total,
});
const another = { ...task, taskUUID: "synthetic-task-2" };
const read = () => taskAPI.list("pageSize=2", new AbortController().signal);

afterEach(() => vi.unstubAllGlobals());

it.each([
  view([task, another], 0),
  view([], 12),
  view([task], 12),
])("accepts a bounded page despite changes after the preceding count", async (payload) => {
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(read()).resolves.toEqual(payload);
});

it.each([
  view([task, { ...task, progress: 80 }]),
  view([task, another, { ...task, taskUUID: "synthetic-task-3" }]),
])("rejects a duplicate task ID or excess row without rendering a partial result", async (payload) => {
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(read()).rejects.toMatchObject({ code: "invalid_response" });
});
