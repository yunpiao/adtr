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
const row = (taskUUID: string, createdAt: string) => ({ ...task, taskUUID, createdAt });
const signal = new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

it.each([
  [row("a", "2026-12-01T00:00:00.000000002Z"), row("z", "2026-12-01T00:00:00.000000001Z")],
  [row("z", "2026-12-01T00:00:00Z"), row("a", "2026-11-30T23:59:59.999999999Z")],
  [row("a", "2026-12-01T09:00:00.01+09:00"), row("z", "2026-12-01T00:00:00.010000000Z")],
  [row("a", "1969-12-31T15:00:00.000000002-09:00"), row("z", "1969-12-31T23:59:59.999999999Z")],
])("keeps the original descending page unchanged even with equal instants or offsets", async (left, right) => {
  const payload = view([left, right], 0);
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(taskAPI.list("pageSize=2", signal)).resolves.toEqual(payload);
});

it.each([
  [row("z", "2026-12-01T00:00:00.000000001Z"), row("a", "2026-12-01T00:00:00.000000002Z")],
  [row("z", "2026-12-01T09:00:00+09:00"), row("a", "2026-11-30T23:00:01-01:00")],
  [row("z", "1969-12-31T23:59:59.999999998Z"), row("a", "1969-12-31T23:59:59.999999999Z")],
])("rejects ascending creation instants without reordering the page", async (left, right) => {
  vi.stubGlobal("fetch", async () => Response.json(view([left, right])));
  await expect(taskAPI.list("pageSize=2", signal)).rejects.toMatchObject({ code: "invalid_response" });
});
