import { afterEach, describe, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const page = (pageIdx: number, pageSize: number) => ({
  page: { pageIdx, pageSize, total: 0, totalPage: 0 },
  tasks: [],
  exhausted: true,
});

afterEach(() => vi.unstubAllGlobals());

function request(query: string, body: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetcher);
  const result = taskAPI.list(query, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    `/api/tasks?${query}`,
    expect.objectContaining({ method: "GET", signal }),
  );
  return result;
}

describe("task list request pagination", () => {
  it("accepts exact sent pagination and an empty out-of-range page", async () => {
    await expect(
      request("pageIdx=7&pageSize=10&taskName=infrastructure.health", page(7, 10)),
    ).resolves.toEqual(page(7, 10));
  });

  it("uses the existing defaults for omitted pagination", async () => {
    await expect(request("domainId=platform", page(1, 20))).resolves.toEqual(
      page(1, 20),
    );
    await expect(request("pageIdx=3", page(3, 20))).resolves.toEqual(page(3, 20));
  });

  it("rejects valid-looking success for a different page", async () => {
    await expect(
      request("pageIdx=7&pageSize=10", page(6, 10)),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects valid-looking success with a different size", async () => {
    await expect(
      request("pageIdx=7&pageSize=10", page(7, 20)),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects a duplicate page key only on success", async () => {
    const query = "pageIdx=1&%70ageIdx=2";
    await expect(request(query, page(1, 20))).rejects.toMatchObject({
      code: "invalid_response",
    });
    await expect(
      request(query, { error: "invalid_input" }, 400),
    ).rejects.toMatchObject({ code: "invalid_input", status: 400 });
  });

  it("preserves an authoritative HTTP error for mismatched or missing data", async () => {
    await expect(
      request("pageIdx=7", { error: "forbidden" }, 403),
    ).rejects.toMatchObject({ code: "forbidden", status: 403 });
  });

  it("accepts a percent-encoded canonical pagination field", async () => {
    await expect(request("pageIdx=%32&pageSize=10", page(2, 10))).resolves.toEqual(
      page(2, 10),
    );
  });
});
