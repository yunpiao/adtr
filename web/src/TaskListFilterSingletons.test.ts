import { afterEach, describe, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const empty = {
  page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 },
  tasks: [],
  exhausted: true,
};

function list(query: string, status = 200, data: unknown = empty) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(data, { status }));
  vi.stubGlobal("fetch", fetcher);
  const result = taskAPI.list(query, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/tasks?" + query,
    expect.objectContaining({ method: "GET", signal }),
  );
  return result;
}

afterEach(() => vi.unstubAllGlobals());

describe("task list filter cardinality on successful reads", () => {
  it.each([
    "state=succeeded&%73tate=failed",
    "state=succeeded&state=succeeded",
    "domainId=platform&domainId=other",
    "taskName=infrastructure.health&%74askName=another.kind",
    "visibility=active&visibility=archived",
    "state=",
    "domainId",
    "taskName=",
    "visibility=",
  ])("rejects %s on a success response", async (query) => {
    await expect(list(query)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each([
    "",
    "state=succeeded&domainId=platform&taskName=infrastructure%2Ehealth",
    "%76isibility=active",
    "visibility=archived",
    "visibility=all",
  ])("retains valid query %s", async (query) => {
    await expect(list(query)).resolves.toEqual(empty);
  });

  it("retains server rejection before checking filter ambiguity", async () => {
    await expect(list("state=failed&state=queued", 400, { error: "invalid_input" }))
      .rejects.toMatchObject({ code: "invalid_input", status: 400 });
  });

  it("retains server visibility denial before checking a success projection", async () => {
    await expect(list("visibility=archived", 403, { error: "forbidden" }))
      .rejects.toMatchObject({ code: "forbidden", status: 403 });
  });
});
