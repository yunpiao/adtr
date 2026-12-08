import { afterEach, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const body = { page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 }, tasks: [], exhausted: true };
afterEach(() => vi.unstubAllGlobals());

async function read(query: string, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(status === 200 ? body : { error: "invalid_input" }, { status }));
  vi.stubGlobal("fetch", fetcher);
  try {
    return await taskAPI.list(query, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/tasks?" + query, expect.objectContaining({method: "GET", signal}));
  }
}

it.each([
  "", "&&", "%74askName=A+B", "taskName=A%3B", "taskName=%25",
  "taskName=%EF%BF%BD", "taskName=%F0%9F%99%82", "taskName=A%26B%3DB",
  "taskName=A&&%70ageSize=20&visibility=all&domainId=ad.lab&",
])("accepts a Go-compatible serialized query %s", async (query) => {
  await expect(read(query)).resolves.toEqual(body);
});

it.each([
  "extra=1", "%65xtra=1", "=abc", "unknown", "pageIdx=1&extra=",
  "?pageIdx=1", "taskName=A;B", "taskName=%", "taskName=%2", "taskName=%QQ",
  "taskName=%FF", "taskName=%C3", "taskName=%ED%A0%80", "taskName=%C0%AF",
])("rejects a success for a query the server will reject %s", async (query) => {
  await expect(read(query)).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([400, 401, 403, 503])("retains HTTP %s before interpreting query syntax", async (status) => {
  await expect(read("taskName=%&extra=1", status)).rejects.toMatchObject({ status });
});
