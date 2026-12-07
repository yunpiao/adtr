import { afterEach, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const body = {
  page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 },
  tasks: [],
  exhausted: true,
};
afterEach(() => vi.unstubAllGlobals());

async function list(query: string, status = 200) {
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
  [""], ["domainId=A"], ["domainId=Alpha-1_2.3"],
  ["domain%49d=Alpha%2D1%5F2%2E3"], ["domainId=."],
  ["domainId=" + "a".repeat(128)],
])("accepts an empty page for a valid domain filter: %s", async (query) => {
  await expect(list(query)).resolves.toEqual(body);
});

it.each([
  ["domainId="], ["domainId=A&domainId=B"],
  ["domainId=A+"], ["domainId=A%0A"], ["domainId=A%00"],
  ["domainId=A%2FB"], ["domainId=A%40B"], ["domainId=%C3%A9"],
  ["domainId=" + "a".repeat(129)],
])("rejects an empty success for a domain rejected by Go: %s", async (query) => {
  await expect(list(query)).rejects.toMatchObject({ code: "invalid_response" });
});

it("keeps the server HTTP error ahead of response validation", async () => {
  await expect(list("domainId=A%2FB", 400)).rejects.toMatchObject({ status: 400 });
});
