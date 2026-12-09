import { afterEach, describe, expect, it, vi } from "vitest";
import { taskAPI, type Task } from "./task-api";

const query = "taskName=infrastructure.health&pageIdx=2&pageSize=10";
const row: Task = {
  taskUUID: "synthetic-task",
  taskName: "infrastructure.health",
  domainId: "platform",
  payloadVersion: 1,
  state: "queued",
  sourceState: "PENDING",
  error: "",
  createdAt: "2024-02-29T10:00:00.123456789+09:00",
  updatedAt: "2024-02-29T01:00:01.1Z",
  attempt: 0,
  maxAttempts: 1,
  progress: 0,
  resultVersion: 0,
  result: null,
  cursor: null,
  parentTaskUUID: "",
  terminalAt: null,
  archived: false,
  visibilityVersion: 0,
};
const page = (tasks: Task[]) => ({
  page: { pageIdx: 2, pageSize: 10, total: 10 + tasks.length, totalPage: tasks.length ? 2 : 1 },
  tasks,
  exhausted: true,
});
function request(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = taskAPI.list(query, signal);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/tasks?" + query,
    expect.objectContaining({ method: "GET", signal }),
  );
  return result;
}
afterEach(() => vi.unstubAllGlobals());

describe("task list timestamp read", () => {
  const malformed: [keyof Task, string][] = [
    ["createdAt", "2025-02-29T01:00:00Z"],
    ["updatedAt", "2026-04-31T01:00:00Z"],
    ["terminalAt", "2026-10-07T24:00:00Z"],
    ["nextAttemptAt", "2026-10-07T00:00:00"],
    ["nextAttemptAt", "2026-10-07T00:00:00.1234567890Z"],
  ];
  it.each(malformed)("rejects invalid %s on a later row", async (key, value) => {
    const result = request(page([row, { ...row, taskUUID: "other", [key]: value }]));
    await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("keeps original valid offset and nanosecond text, nullable and optional fields", async () => {
    const terminal: Task = {
      ...row,
      taskUUID: "terminal",
      state: "succeeded", sourceState: "SUCCESS",
      terminalAt: "2024-02-29T10:00:02.000000001+09:00",
    };
    const waiting: Task = {
      ...row,
      taskUUID: "waiting",
      nextAttemptAt: "2024-02-29T10:00:03.000001+09:00",
    };
    const response = page([row, terminal, waiting]);
    await expect(request(response)).resolves.toEqual(response);
    await expect(request(page([]))).resolves.toEqual(page([]));
  });

  it("preserves authoritative HTTP errors", async () => {
    await expect(request({ error: "forbidden" }, 403)).rejects.toMatchObject({
      code: "forbidden",
      status: 403,
    });
  });
});

it("rejects a later nonterminal row with completion evidence", async () => {
  const later: Task = { ...row, taskUUID: "later", state: "running", sourceState: "STARTED", terminalAt: row.updatedAt };
  await expect(request(page([row, later]))).rejects.toMatchObject({ code: "invalid_response" });
});

it("keeps a legacy terminal row without a backfillable completion time", async () => {
  const legacy: Task = { ...row, taskUUID: "legacy", state: "cancelled", sourceState: "REVOKED" };
  const value = page([row, legacy]);
  await expect(request(value)).resolves.toEqual(value);
});
