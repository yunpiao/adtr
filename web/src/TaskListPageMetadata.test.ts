import { afterEach, expect, it, vi } from "vitest";
import { taskAPI, type Task } from "./task-api";

const task: Task = {
  taskUUID: "00000000-0000-4000-8000-000000000001",
  taskName: "infrastructure.health",
  domainId: "platform",
  payloadVersion: 1,
  state: "succeeded",
  sourceState: "succeeded",
  error: "",
  createdAt: "2026-12-03T00:00:00Z",
  updatedAt: "2026-12-03T00:00:01Z",
  attempt: 1,
  maxAttempts: 1,
  progress: 100,
  resultVersion: 1,
  result: null,
  cursor: null,
  parentTaskUUID: "",
  terminalAt: "2026-12-03T00:00:01Z",
  archived: false,
  visibilityVersion: 0,
};
const view = (pageIdx: number, total: number, tasks: Task[] = []) => ({
  page: { pageIdx, pageSize: 2, total, totalPage: Math.ceil(total / 2) },
  tasks,
  exhausted: (pageIdx - 1) * 2 + tasks.length >= total,
});

function read(pageIdx: number, body: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetcher);
  const response = taskAPI.list(`pageIdx=${pageIdx}&pageSize=2`, signal);
  expect(fetcher).toHaveBeenCalledWith(
    `/api/tasks?pageIdx=${pageIdx}&pageSize=2`,
    expect.objectContaining({ method: "GET", signal }),
  );
  return response;
}
afterEach(() => vi.unstubAllGlobals());

it.each([
  view(1, 0),
  view(2, 3, [task]),
  view(3, 3),
  view(2, 0, [task]), // rows inserted after COUNT
  view(1, 5), // rows removed after COUNT
  view(2, 3), // a page within the observed count can be empty after COUNT
])("accepts consistent metadata on normal, out-of-range, and concurrent pages", async (payload) => {
  await expect(read(payload.page.pageIdx, payload)).resolves.toEqual(payload);
});

const partial = view(2, 3, [task]);
it.each([
  { ...partial, page: { ...partial.page, totalPage: 1 } },
  { ...partial, page: { ...partial.page, totalPage: 3 } },
  { ...view(1, 0), page: { ...view(1, 0).page, totalPage: 1 } },
  { ...partial, exhausted: false },
  { ...view(2, 3), exhausted: true },
  { ...view(3, 3), exhausted: false },
])("rejects contradictions in totalPage or exhausted", async (payload) => {
  await expect(read(payload.page.pageIdx, payload))
    .rejects.toMatchObject({ code: "invalid_response" });
});

it("preserves an HTTP failure instead of validating success metadata", async () => {
  await expect(read(1, { error: "forbidden" }, 403))
    .rejects.toMatchObject({ code: "forbidden", status: 403 });
});
