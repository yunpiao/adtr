import { afterEach, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const id = "10000000-0000-4000-8000-000000000001";
const now = "2024-02-29T23:59:59.123456789Z";
function task() {
  const value = {
    taskUUID: id, taskName: "example", domainId: "platform", state: "retry_wait",
    payloadVersion: 1, sourceState: "RETRY_WAIT", error: "", parentTaskUUID: "",
    createdAt: now, updatedAt: now, terminalAt: null as string | null,
    nextAttemptAt: "2024-03-01T01:00:00+01:00" as string | undefined,
    attempt: 1, maxAttempts: 3, progress: 50, resultVersion: 0,
    archived: false, visibilityVersion: 1, result: null, cursor: null,
  };
  return value as Omit<typeof value, "nextAttemptAt"> & { nextAttemptAt?: string };
}
afterEach(() => vi.unstubAllGlobals());
const page = { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 };
async function read(path: string, call: (signal: AbortSignal) => Promise<unknown>, data: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(data, { status }));
  vi.stubGlobal("fetch", fetcher);
  try {
    return await call(signal);
  } finally {
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(path, expect.objectContaining({ method: "GET", signal }));
  }
}
it.each(["typo", "ACTIVE", "all ", "all%00"])("rejects malformed list visibility %s on success", async (v) => {
  const query = "visibility=" + v;
  const payload = { page, tasks: [task()], exhausted: true };
  await expect(read("/api/tasks?" + query, (s) => taskAPI.list(query, s), payload))
    .rejects.toMatchObject({ code: "invalid_response" });
});
it.each(["", "typo", "ACTIVE", "all "])("rejects malformed detail visibility %s on success", async (v) => {
  const params = new URLSearchParams({ taskUUID: id, visibility: v });
  await expect(read("/api/tasks/detail?" + params, (s) => taskAPI.detail(id, s, v), { task: task(), events: [] }))
    .rejects.toMatchObject({ code: "invalid_response" });
});
it.each(["active", "archived", "all"])("retains list visibility %s and tolerates projection drift", async (v) => {
  const query = "%76isibility=" + v;
  const payload = { page, tasks: [{ ...task(), archived: v === "active" }], exhausted: true };
  await expect(read("/api/tasks?" + query, (s) => taskAPI.list(query, s), payload)).resolves.toEqual(payload);
});
it.each(["active", "archived", "all"])("retains supported detail visibility %s", async (v) => {
  const params = new URLSearchParams({ taskUUID: id, ...(v !== "active" ? { visibility: v } : {}) });
  const payload = { task: { ...task(), archived: v === "archived" }, events: [] };
  await expect(read("/api/tasks/detail?" + params, (s) => taskAPI.detail(id, s, v), payload)).resolves.toEqual(payload);
});
it("retains list validation error instead of a malformed-success error", async () => {
  const query = "visibility=typo";
  await expect(read("/api/tasks?" + query, (s) => taskAPI.list(query, s), { error: "invalid_input" }, 400))
    .rejects.toMatchObject({ code: "invalid_input", status: 400 });
});
it("retains detail read denial and leaves validation after transport", async () => {
  const params = new URLSearchParams({ taskUUID: id, visibility: "typo" });
  await expect(read("/api/tasks/detail?" + params, (s) => taskAPI.detail(id, s, "typo"), { error: "forbidden" }, 403))
    .rejects.toMatchObject({ code: "forbidden", status: 403 });
});
