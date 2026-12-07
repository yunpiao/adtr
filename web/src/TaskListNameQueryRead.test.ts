import { afterEach, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const body = {
  page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 },
  tasks: [],
  exhausted: true,
};
afterEach(() => vi.unstubAllGlobals());

async function read(query: string, status = 200) {
  const fetcher = vi.fn(async () =>
    Response.json(status === 200 ? body : { error: "invalid_input" }, { status }),
  );
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  try {
    return await taskAPI.list(query, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      "/api/tasks?" + query,
      expect.objectContaining({ method: "GET", signal }),
    );
  }
}

it.each([
  [""], ["taskName=Mixed.Name+With+Spaces"], ["taskName=%EF%BF%BD"],
  ["taskName=" + "a".repeat(64)], ["%74askName=" + "%61".repeat(64)],
  ["taskName=" + encodeURIComponent("é".repeat(32))],
  ["taskName=" + encodeURIComponent("中".repeat(21) + "a")],
  ["taskName=" + encodeURIComponent("🙂".repeat(16))],
])("accepts an empty page for a valid task name filter %s", async (query) => {
  await expect(read(query)).resolves.toEqual(body);
});

it.each([
  ["taskName="], ["taskName=a&taskName=b"],
  ["taskName=" + "a".repeat(65)],
  ["taskName=" + encodeURIComponent("é".repeat(32) + "a")],
  ["taskName=" + encodeURIComponent("中".repeat(21) + "ab")],
  ["taskName=" + encodeURIComponent("🙂".repeat(16) + "a")],
])("rejects an empty page for a task name exceeding Go's byte bound: %s", async (query) => {
  await expect(read(query)).rejects.toMatchObject({ code: "invalid_response" });
});
it("preserves HTTP denial before inspecting the success contract", async () => {
  await expect(read("taskName=" + "a".repeat(65), 403)).rejects.toMatchObject({
    status: 403,
  });
});
