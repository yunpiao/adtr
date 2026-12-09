import { afterEach, expect, it, vi } from "vitest";
import { taskAPI, type Task, type TaskEvent } from "./task-api";

const task: Task = {
  taskUUID: "task-synthetic",
  taskName: "infrastructure.health",
  domainId: "",
  payloadVersion: 1,
  state: "running",
  sourceState: "STARTED",
  error: "",
  createdAt: "2026-10-10T00:00:00Z",
  updatedAt: "2026-10-10T00:00:01Z",
  attempt: 1,
  maxAttempts: 2,
  progress: 32,
  resultVersion: 1,
  result: null,
  cursor: null,
  parentTaskUUID: "",
  terminalAt: null,
  archived: false,
  visibilityVersion: 0,
};
const event = (id: number, createdAt = task.createdAt): TaskEvent => ({
  id,
  action: "claimed",
  state: "running",
  attempt: 1,
  resultVersion: 1,
  createdAt,
});
const input = (events: TaskEvent[]) => ({ task, events });

afterEach(() => vi.unstubAllGlobals());

function respond(value: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(value, { status }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

it("preserves ascending event IDs with gaps, independent of timestamp order", async () => {
  const value = input([event(3, task.updatedAt), event(9, task.createdAt)]);
  const fetcher = respond(value);
  const { signal } = new AbortController();
  await expect(taskAPI.detail(task.taskUUID, signal)).resolves.toEqual(value);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/tasks/detail?taskUUID=task-synthetic",
    expect.objectContaining({ method: "GET", signal }),
  );
});
it("retains nanosecond and offset event timestamps in event-ID order", async () => {
  const value = input([
    event(3, "2024-02-29T23:59:59.123456789Z"),
    event(9, "2024-02-29T23:59:59.123456780+01:00"),
  ]);
  respond(value);
  await expect(taskAPI.detail(task.taskUUID, new AbortController().signal)).resolves.toEqual(value);
});
it.each([
  "1900-02-29T00:00:00Z",
  "2024-04-31T00:00:00Z",
  "2024-04-30T24:00:00Z",
  "2024-04-30T23:59:59",
])("rejects a whole timeline containing invalid event time %s", async (createdAt) => {
  respond(input([event(2), event(3, createdAt)]));
  await expect(taskAPI.detail(task.taskUUID, new AbortController().signal)).rejects.toMatchObject({
    code: "invalid_response",
  });
});
it("accepts an empty timeline and retains the archived request path", async () => {
  const value = { ...input([]), task: { ...task, archived: true } };
  const fetcher = respond(value);
  const { signal } = new AbortController();
  await expect(taskAPI.detail(task.taskUUID, signal, "archived")).resolves.toEqual(value);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/tasks/detail?taskUUID=task-synthetic&visibility=archived",
    expect.objectContaining({ method: "GET", signal }),
  );
});
it.each([
  ["active", true],
  ["archived", false],
] as const)("rejects a mismatched archived flag for %s detail", async (visibility, archived) => {
  respond({ task: { ...task, archived }, events: [] });
  await expect(
    taskAPI.detail(task.taskUUID, new AbortController().signal, visibility),
  ).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([false, true])("accepts archived=%s in all-mode detail", async (archived) => {
  const value = { task: { ...task, archived }, events: [] };
  const fetcher = respond(value);
  const { signal } = new AbortController();
  await expect(taskAPI.detail(task.taskUUID, signal, "all")).resolves.toEqual(value);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/tasks/detail?taskUUID=task-synthetic&visibility=all",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("accepts exactly the documented backend maximum event count", async () => {
  const value = input(Array.from({ length: 1000 }, (_, index) => event(index + 1)));
  respond(value);
  await expect(taskAPI.detail(task.taskUUID, new AbortController().signal)).resolves.toEqual(value);
});
for (const [label, value] of [
  ["a duplicate ID", input([event(3), event(3)])],
  ["a descending pair", input([event(3), event(2)])],
  ["an oversized success", input(Array.from({ length: 1001 }, (_, index) => event(index + 1)))],
  ["another task", { ...input([event(1)]), task: { ...task, taskUUID: "other" } }],
] as const) {
  it(`rejects the entire detail for ${label}`, async () => {
    respond(value);
    await expect(taskAPI.detail(task.taskUUID, new AbortController().signal)).rejects.toMatchObject({
      code: "invalid_response",
    });
  });
}
it("preserves the real server result-too-large response", async () => {
  respond({ error: "result_too_large" }, 422);
  await expect(taskAPI.detail(task.taskUUID, new AbortController().signal)).rejects.toMatchObject({
    code: "result_too_large",
    status: 422,
  });
});
it("preserves the original request cancellation reason", async () => {
  const controller = new AbortController();
  const reason = new DOMException("fixture cancellation", "AbortError");
  vi.stubGlobal("fetch", vi.fn(async () => {
    controller.abort(reason);
    throw reason;
  }));
  await expect(taskAPI.detail(task.taskUUID, controller.signal)).rejects.toBe(reason);
});

it.each([1, 2, 5])("allows attempt zero and the immutable limit %s, even after a concurrent update", async (maxAttempts) => {
  const value = {
    task: { ...task, attempt: 0, resultVersion: 0, maxAttempts },
    events: [
      { ...event(3), action: "submitted", state: "queued", attempt: 0, resultVersion: 0 },
      { ...event(9), action: "started", attempt: maxAttempts, resultVersion: maxAttempts },
    ],
  };
  respond(value);
  await expect(taskAPI.detail(task.taskUUID, new AbortController().signal)).resolves.toEqual(value);
});

it.each([1, 2, 5])("rejects any event exceeding the immutable limit %s", async (maxAttempts) => {
  respond({
    task: { ...task, maxAttempts },
    events: [{ ...event(3), attempt: maxAttempts + 1 }, event(9)],
  });
  await expect(taskAPI.detail(task.taskUUID, new AbortController().signal)).rejects.toMatchObject({
    code: "invalid_response",
  });
});
