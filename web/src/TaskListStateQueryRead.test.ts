import { afterEach, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const body = { page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 }, tasks: [], exhausted: true };
afterEach(() => vi.unstubAllGlobals());
async function read(query: string, status = 200) {
  const fetcher = vi.fn(async () => Response.json(status === 200 ? body : { error: "invalid_task_filter" }, { status }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  try {
    return await taskAPI.list(query, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/tasks?" + query, expect.objectContaining({ method: "GET", signal }));
  }
}

it.each([
  [""], ["state=queued"], ["state=running"], ["state=retry_wait"],
  ["state=cancel_requested"], ["state=succeeded"], ["state=failed"],
  ["state=partial_failed"], ["state=dead_letter"], ["state=cancelled"],
  ["st%61te=retry%5fwait"],
])("preserves empty results for valid filter %s", async (query) => {
  await expect(read(query)).resolves.toEqual(body);
});

it.each([
  ["state=success"], ["state=SUCCESS"], ["state=RUNNING"], ["state=running%20"],
  ["state=cancel-requested"], ["state="], ["state=queued&state=running"],
])("rejects success for invalid filter %s even with no rows", async (query) => {
  await expect(read(query)).rejects.toMatchObject({ code: "invalid_response" });
});
it("preserves the real HTTP error for an invalid filter", async () => {
  await expect(read("state=SUCCESS", 400)).rejects.toMatchObject({ status: 400 });
});
