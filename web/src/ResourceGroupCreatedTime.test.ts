import { afterEach, describe, expect, it, vi } from "vitest";
import { readResourceGroupDetail, readResourceGroupList } from "./resource-api";

const id = "Synthetic_1";
const meta = (createTime: unknown) => ({
  id, name: "SyntheticGroup", mark: "", applyRoleCount: 0, datas: [], createTime,
});

const cases = [
  { name: "detail", path: "/api/resources/groups/detail?id=" + id,
    body: (value: unknown) => ({ meta: meta(value) }),
    read: (signal: AbortSignal) => readResourceGroupDetail(id, signal) },
  { name: "list", path: "/api/resources/groups?",
    body: (value: unknown) => ({
      metas: [meta(value)], page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 },
      exhausted: true,
    }),
    read: (signal: AbortSignal) => readResourceGroupList("", signal) },
];

afterEach(() => vi.unstubAllGlobals());

describe.each(cases)("resource group creation time projection", item => {
  function check(payload: unknown, status = 200) {
    const signal = new AbortController().signal;
    const fetcher = vi.fn(async () => Response.json(payload, { status }));
    vi.stubGlobal("fetch", fetcher);
    const pending = item.read(signal);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      item.path, expect.objectContaining({ method: "GET", signal }),
    );
    return pending;
  }
  it.each([
    "2024-02-29T00:00:00Z",
    "2026-12-05T00:00:01.000001Z",
    "2026-12-05T00:00:01.000000001Z",
  ])("preserves the exact UTC value %s", async stamp => {
    const body = item.body(stamp);
    await expect(check(body)).resolves.toEqual(body);
  });
  it.each([
    "",
    "2025-02-29T00:00:00Z",
    "2026-04-31T00:00:00Z",
    "2026-12-05T24:00:00Z",
    "2026-12-05T00:00:00",
    "2026-12-05T00:00:00+00:00",
    "2026-12-05T00:00:00.0000000001Z",
    "2026-12-05T00:00:00Z\n",
    null,
  ])("rejects a malformed creation time %s", async stamp => {
    await expect(check(item.body(stamp))).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("keeps authoritative HTTP denial", async () => {
    await expect(check({ error: "forbidden" }, 403)).rejects.toMatchObject({
      code: "forbidden", status: 403,
    });
  });
});
